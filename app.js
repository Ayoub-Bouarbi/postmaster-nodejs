const express = require('express');
const session = require('express-session');
const path = require('path');
const fileUpload = require('express-fileupload');
const { google } = require('googleapis');
const moment = require('moment');

const { getFlow, loadCredentialsFromSession } = require('./google_oauth');
const { PostmasterToolsClient, getReputationColor } = require('./postmaster_api');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(fileUpload());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('static'));
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'templates'));

// Session configuration
app.use(session({
    secret: process.env.FLASK_SECRET_KEY || 'a-very-secret-and-random-string-for-production',
    name: 'google-login-session',
    resave: false,
    saveUninitialized: false,
    cookie: { 
        secure: process.env.NODE_ENV === 'production', // true in production (HTTPS)
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000, // 24 hours
        sameSite: 'lax'
    }
}));

// Caching Setup
const apiCache = {};
const CACHE_DURATION = 15 * 60 * 1000; // 15 minutes in milliseconds

// --- Authentication Middleware ---
function loginRequired(req, res, next) {
    if (!req.session.credentials) {
        if (req.path.startsWith('/api/')) {
            return res.status(401).json({ error: "Authentication required" });
        }
        return res.redirect('/login');
    }

    try {
        const creds = loadCredentialsFromSession(req.session.credentials);
        
        if (!creds) {
            throw new Error("Could not load credentials from session.");
        }

        // Check if token is expired (check expiry_date timestamp)
        const isExpired = creds.credentials.expiry_date && creds.credentials.expiry_date < Date.now();
        
        if (isExpired && creds.credentials.refresh_token) {
            console.log("Credentials expired, attempting to refresh token.");
            creds.refreshAccessToken((err, tokens) => {
                if (err) {
                    console.error("Token refresh failed:", err);
                    delete req.session.credentials;
                    req.session.flashMessage = { type: 'error', text: 'Your session has expired. Please log in again.' };
                    return res.redirect('/login');
                }
                req.session.credentials = tokens;
                console.log("Token refreshed and session updated.");
                next();
            });
        } else {
            next();
        }

    } catch (error) {
        console.error("Authentication check failed:", error.message);
        delete req.session.credentials;
        
        if (req.path.startsWith('/api/')) {
            return res.status(401).json({ error: "Authentication failed or session expired" });
        }
        
        req.session.flashMessage = { type: 'error', text: 'Your session has expired. Please log in again.' };
        return res.redirect('/login');
    }
}

// --- Helper Functions ---
function getPostmasterClient(req) {
    const creds = loadCredentialsFromSession(req.session.credentials);
    return new PostmasterToolsClient(creds);
}

async function processSingleDomainStats(req, domain, startDateStr, endDateStr) {
    const pmClient = getPostmasterClient(req);
    
    try {
        const startDate = moment(startDateStr, 'YYYY-MM-DD');
        const endDate = moment(endDateStr, 'YYYY-MM-DD');
        
        if (!startDate.isValid() || !endDate.isValid()) {
            return {};
        }

        const days = endDate.diff(startDate, 'days') + 1;
        const dateList = Array.from({ length: days }, (_, i) => 
            startDate.clone().add(i, 'days')
        );
        
        const domainStats = { domain: domain, daily_stats: {} };
        
        for (const date of dateList) {
            const stats = await pmClient._getDailyStats(domain, date);
            if (stats) {
                const metrics = pmClient.extractMetrics(stats);
                domainStats.daily_stats[date.format('YYYY-MM-DD')] = metrics;
            }
        }
        
        return domainStats;
    } catch (error) {
        console.error("Error processing domain stats:", error);
        return {};
    }
}

// --- Routes ---
app.get('/', (req, res) => {
    if (req.session.credentials) {
        return res.redirect('/custom');
    }
    res.redirect('/login');
});

app.get('/login', (req, res) => {
    if (req.session.credentials) {
        return res.redirect('/custom');
    }
    
    let projectId = null;
    try {
        if (req.session.client_secret_json) {
            const clientConfig = JSON.parse(req.session.client_secret_json);
            projectId = clientConfig.web?.project_id;
        }
    } catch (error) {
        console.error("Error parsing client secret:", error);
    }

    const flashMessage = req.session.flashMessage;
    delete req.session.flashMessage;

    res.render('login', { 
        current_year: new Date().getFullYear(),
        client_project_id: projectId,
        flashMessage: flashMessage
    });
});

app.post('/login', (req, res) => {
    if (!req.files || !req.files.client_secret_file) {
        req.session.flashMessage = { type: 'error', text: 'No file part in the request.' };
        return res.redirect('/login');
    }
    
    const file = req.files.client_secret_file;
    
    if (!file.name) {
        req.session.flashMessage = { type: 'error', text: 'No selected file.' };
        return res.redirect('/login');
    }
    
    try {
        const clientSecretStr = file.data.toString('utf-8');
        const newSecretJson = JSON.parse(clientSecretStr);

        if (!newSecretJson.web || !newSecretJson.web.client_id) {
            throw new Error("Invalid client_secret.json structure.");
        }
        
        req.session.client_secret_json = clientSecretStr;
        req.session.flashMessage = { type: 'success', text: 'API Credentials file uploaded successfully. You can now sign in.' };
        delete req.session.credentials;

    } catch (error) {
        req.session.flashMessage = { type: 'error', text: `Error processing credentials file: ${error.message}` };
    }
    
    res.redirect('/login');
});

app.get('/auth', (req, res) => {
    if (!req.session.client_secret_json) {
        req.session.flashMessage = { type: 'error', text: 'Please provide your Google API credentials before signing in.' };
        return res.redirect('/login');
    }
    
    try {
        const clientConfig = JSON.parse(req.session.client_secret_json);
        const oauth2Client = getFlow(clientConfig);
        
        const authUrl = oauth2Client.generateAuthUrl({
            access_type: 'offline',
            scope: ['https://www.googleapis.com/auth/postmaster.readonly'],
            prompt: 'consent',
            include_granted_scopes: true
        });
        
        req.session.oauth_state = 'state_' + Date.now();
        res.redirect(authUrl);
    } catch (error) {
        req.session.flashMessage = { type: 'error', text: `Could not start authentication. Check your API credentials. Error: ${error.message}` };
        res.redirect('/login');
    }
});

app.get('/oauth2callback', async (req, res) => {
    console.log('OAuth callback received');
    console.log('Session before:', req.session);
    
    const state = req.session.oauth_state;
    delete req.session.oauth_state;
    
    if (!state) {
        console.error('No state in session');
        return res.status(400).send("Invalid state parameter. Please try logging in again.");
    }
    
    try {
        if (!req.session.client_secret_json) {
            console.error('No client_secret_json in session');
            req.session.flashMessage = { type: 'error', text: 'Session expired. Please upload credentials again.' };
            return res.redirect('/login');
        }
        
        const clientConfig = JSON.parse(req.session.client_secret_json);
        const oauth2Client = getFlow(clientConfig);
        
        console.log('Getting token with code:', req.query.code?.substring(0, 10) + '...');
        const { tokens } = await oauth2Client.getToken(req.query.code);
        console.log('Tokens received:', { has_access_token: !!tokens.access_token, has_refresh_token: !!tokens.refresh_token });
        
        req.session.credentials = tokens;
        
        // Force session save before redirect
        req.session.save((err) => {
            if (err) {
                console.error('Session save error:', err);
                req.session.flashMessage = { type: 'error', text: 'Failed to save session. Please try again.' };
                return res.redirect('/login');
            }
            console.log('Session saved successfully, redirecting to /custom');
            res.redirect('/custom');
        });
        
    } catch (error) {
        console.error("Error during OAuth token fetch:", error);
        req.session.flashMessage = { type: 'error', text: `An error occurred during authentication: ${error.message}` };
        res.redirect('/login');
    }
});

app.get('/logout', (req, res) => {
    delete req.session.credentials;
    delete req.session.custom_domains;
    req.session.flashMessage = { type: 'success', text: 'You have been logged out.' };
    res.redirect('/login');
});

// --- API Endpoints ---
app.get('/api/custom_domain_data/:domain_name', loginRequired, async (req, res) => {
    const domainName = req.params.domain_name;
    const startDate = req.query.start_date;
    const endDate = req.query.end_date;
    
    const cacheKey = `${domainName}-${startDate}-${endDate}`;
    
    if (apiCache[cacheKey] && Date.now() - apiCache[cacheKey].timestamp < CACHE_DURATION) {
        console.log(`Returning cached data for key: ${cacheKey}`);
        return res.json(apiCache[cacheKey].data);
    }
    
    console.log(`Cache miss or expired for key: ${cacheKey}. Fetching new data from API.`);
    const domainData = await processSingleDomainStats(req, domainName, startDate, endDate);
    
    apiCache[cacheKey] = { data: domainData, timestamp: Date.now() };
    res.json(domainData);
});

app.get('/api/domains', loginRequired, async (req, res) => {
    const customDomains = req.session.custom_domains || [];
    if (customDomains.length > 0) {
        return res.json(customDomains.sort());
    }
    
    const pmClient = getPostmasterClient(req);
    const domains = await pmClient.listVerifiedDomains();
    const cleanedDomains = domains.map(name => name.replace('domains/', ''));
    res.json(cleanedDomains.sort());
});

app.get('/api/stat/:domain', loginRequired, async (req, res) => {
    const domain = req.params.domain;
    const pmClient = getPostmasterClient(req);
    
    const stats = await pmClient.findNearestAvailableStat(domain);
    if (stats) {
        const metrics = pmClient.extractMetrics(stats);
        metrics.domain = domain;
        metrics.reputation_color_class = getReputationColor(metrics.overall_reputation || 'NONE');
        return res.json(metrics);
    }
    
    res.status(404).json({ status: 'No data available' });
});

app.get('/api/historical_stats/:domain', loginRequired, async (req, res) => {
    const domain = req.params.domain;
    const pmClient = getPostmasterClient(req);
    
    const endDateStr = req.query.end_date || moment().subtract(2, 'days').format('YYYY-MM-DD');
    const startDateStr = req.query.start_date || moment().subtract(8, 'days').format('YYYY-MM-DD');
    
    const startDate = moment(startDateStr, 'YYYY-MM-DD');
    const endDate = moment(endDateStr, 'YYYY-MM-DD');
    
    if (!startDate.isValid() || !endDate.isValid()) {
        return res.status(400).json({ error: 'Invalid date format. Use YYYY-MM-DD.' });
    }
    
    const days = endDate.diff(startDate, 'days') + 1;
    const dateList = Array.from({ length: days }, (_, i) => 
        startDate.clone().add(i, 'days')
    );
    
    const repMap = { 'HIGH': 4, 'MEDIUM': 3, 'LOW': 2, 'BAD': 1 };
    
    const chartData = {
        labels: [],
        userReportedSpam: [],
        domainReputation: [],
        ipReputation: [],
        deliveryErrors: []
    };
    
    for (const date of dateList) {
        chartData.labels.push(date.format('YYYY-MM-DD'));
        const stats = await pmClient._getDailyStats(domain, date);
        
        if (stats) {
            const metrics = pmClient.extractMetrics(stats);
            chartData.userReportedSpam.push(metrics.user_reported_spam_rate);
            chartData.deliveryErrors.push(metrics.delivery_errors_rate);
            
            const domainRepStr = metrics.overall_reputation || 'NONE';
            chartData.domainReputation.push(domainRepStr === 'NONE' ? null : repMap[domainRepStr]);
            
            const ipRepStr = metrics.true_ip_reputation || 'NONE';
            chartData.ipReputation.push(ipRepStr === 'NONE' ? null : repMap[ipRepStr]);
        } else {
            chartData.userReportedSpam.push(null);
            chartData.domainReputation.push(null);
            chartData.ipReputation.push(null);
            chartData.deliveryErrors.push(null);
        }
    }
    
    res.json(chartData);
});

// --- HTML Pages ---
app.get('/domain', loginRequired, (req, res) => {
    res.render('single_domain', { current_year: new Date().getFullYear() });
});

app.get('/custom', loginRequired, (req, res) => {
    console.log('Custom page - has credentials:', !!req.session.credentials);
    const sessionDomains = req.session.custom_domains || [];
    res.render('custom_list', {
        session_domains: sessionDomains,
        current_year: new Date().getFullYear()
    });
});

app.post('/custom', loginRequired, (req, res) => {
    const rawDomains = req.body.domains || '';
    const domainList = [...new Set(
        rawDomains.split(/[\s,;]+/)
            .map(d => d.trim())
            .filter(d => d)
    )].sort();
    
    req.session.custom_domains = domainList;
    res.redirect('/custom');
});

app.get('/custom/clear', loginRequired, (req, res) => {
    delete req.session.custom_domains;
    res.redirect('/custom');
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Error:', err);
    res.status(500).json({ 
        error: 'Internal Server Error', 
        message: err.message,
        stack: process.env.NODE_ENV === 'development' ? err.stack : undefined
    });
});

// Start server
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});