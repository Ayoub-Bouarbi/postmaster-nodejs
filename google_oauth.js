const { google } = require('googleapis');

const SCOPES = [
    "https://www.googleapis.com/auth/postmaster.readonly",
];

function getFlow(clientConfig) {
    if (!clientConfig) {
        throw new Error("Client configuration is required to create an OAuth flow.");
    }

    const redirectUri = clientConfig.web?.redirect_uris?.[0];
    if (!redirectUri) {
        throw new Error("redirect_uris not found in client configuration.");
    }

    const oauth2Client = new google.auth.OAuth2(
        clientConfig.web.client_id,
        clientConfig.web.client_secret,
        redirectUri
    );

    return oauth2Client;
}

function loadCredentialsFromSession(sessionTokenInfo) {
    if (!sessionTokenInfo) {
        return null;
    }

    let expiryDate = null;
    if (sessionTokenInfo.expiry_date) {
        expiryDate = sessionTokenInfo.expiry_date;
    } else if (sessionTokenInfo.expiry) {
        try {
            expiryDate = new Date(sessionTokenInfo.expiry).getTime();
        } catch (error) {
            console.error("Error parsing expiry:", error);
        }
    }

    const oauth2Client = new google.auth.OAuth2(
        sessionTokenInfo.client_id,
        sessionTokenInfo.client_secret,
        sessionTokenInfo.redirect_uri
    );

    oauth2Client.setCredentials({
        access_token: sessionTokenInfo.access_token || sessionTokenInfo.token,
        refresh_token: sessionTokenInfo.refresh_token,
        scope: sessionTokenInfo.scope || SCOPES.join(' '),
        token_type: sessionTokenInfo.token_type || 'Bearer',
        expiry_date: expiryDate
    });

    return oauth2Client;
}

module.exports = {
    getFlow,
    loadCredentialsFromSession,
    SCOPES
};