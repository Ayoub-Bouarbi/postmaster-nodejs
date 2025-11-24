const { google } = require('googleapis');
const moment = require('moment');

class IpReputation {
    constructor(reputation, ipPrefix = null) {
        this.reputation = reputation;
        this.ip_prefix = ipPrefix;
    }
}

class PostmasterToolsClient {
    constructor(credentials) {
        this.credentials = credentials;
        try {
            this.service = google.gmailpostmastertools({ 
                version: 'v1', 
                auth: this.credentials 
            });
            console.log("Postmaster Tools service initialized successfully.");
        } catch (error) {
            console.error(`Failed to initialize Postmaster Tools service: ${error}`);
            this.service = null;
        }
    }

    async listVerifiedDomains() {
        if (!this.service) {
            return [];
        }
        try {
            const response = await this.service.domains.list();
            const domains = response.data.domains || [];
            return domains.map(d => d.name).filter(name => name);
        } catch (error) {
            console.error(`Error listing verified domains: ${error}`);
            return [];
        }
    }

    async _getDailyStats(domainName, dateObj) {
        if (!this.service) {
            return null;
        }
        try {
            // Format: YYYYMMDD
            const dateStr = moment(dateObj).format('YYYYMMDD');
            const resourceName = `domains/${domainName}/trafficStats/${dateStr}`;
            
            const response = await this.service.domains.trafficStats.get({
                name: resourceName
            });
            
            return response.data;
        } catch (error) {
            if (error.code === 400 || error.code === 404) {
                console.log(`No data for ${domainName} on ${moment(dateObj).format('YYYY-MM-DD')}.`);
            } else {
                console.error(`An unexpected error occurred for ${domainName}: ${error}`);
            }
            return null;
        }
    }

    async findNearestAvailableStat(domainName, daysBack = 30) {
        const today = moment();
        
        for (let i = 2; i <= daysBack + 1; i++) {
            const targetDate = today.clone().subtract(i, 'days');
            const stats = await this._getDailyStats(domainName, targetDate);
            
            if (stats) {
                stats.date = targetDate.format('YYYY-MM-DD');
                return stats;
            }
        }
        return null;
    }

    extractMetrics(stats) {
        if (!stats) {
            return {};
        }
        
        const [trueIpRep, ipRepList] = this._processIpReputations(stats.ipReputations || []);
        
        const deliveryErrorsList = stats.deliveryErrors || [];
        let totalErrorRate = 0;
        
        if (Array.isArray(deliveryErrorsList)) {
            deliveryErrorsList.forEach(error => {
                if (error && typeof error.errorRatio === 'number') {
                    totalErrorRate += error.errorRatio;
                }
            });
        }
        
        const deliveryErrorsPercentage = Math.round(totalErrorRate * 100 * 100) / 100;

        const extractedData = {
            date: stats.date,
            spam_rate: this._safeGetFraction(stats, 'spamRatio'),
            delivery_errors_rate: deliveryErrorsPercentage,
            tls_rate: this._safeGetFraction(stats, 'inboundEncryptionRatio'),
            user_reported_spam_rate: this._safeGetFraction(stats, 'userReportedSpamRatio'),
            spf_rate: this._safeGetFraction(stats, 'spfSuccessRatio'),
            dkim_rate: this._safeGetFraction(stats, 'dkimSuccessRatio'),
            dmarc_rate: this._safeGetFraction(stats, 'dmarcSuccessRatio'),
            ip_reputations: ipRepList,
            true_ip_reputation: trueIpRep,
            overall_reputation: (stats.domainReputation || 'NONE').toUpperCase()
        };
        
        return extractedData;
    }

    _safeGetFraction(stats, key) {
        try {
            const value = stats[key] !== undefined ? stats[key] : 0.0;
            return Math.round(value * 100 * 100) / 100;
        } catch (error) {
            return 0.0;
        }
    }

    _processIpReputations(ipReputationsData) {
        if (!ipReputationsData || !Array.isArray(ipReputationsData)) {
            return ['NONE', []];
        }

        const parsedList = [];
        let trueReputation = 'NONE';

        ipReputationsData.forEach(repData => {
            const sampleIps = repData.sampleIps || [];
            const ipPrefix = sampleIps.length > 0 ? sampleIps[0] : null;
            const reputation = (repData.reputation || 'NONE').toUpperCase();

            parsedList.push(new IpReputation(reputation, ipPrefix));

            if (ipPrefix && trueReputation === 'NONE') {
                trueReputation = reputation;
            }
        });
        
        return [trueReputation, parsedList];
    }
}

function getReputationColor(reputationLevel) {
    const colors = {
        "HIGH": "text-green-500 bg-green-100",
        "MEDIUM": "text-yellow-600 bg-yellow-100",
        "LOW": "text-orange-600 bg-orange-100",
        "BAD": "text-red-600 bg-red-100",
        "NONE": "text-gray-500 bg-gray-100"
    };
    
    const level = String(reputationLevel).toUpperCase();
    return colors[level] || "text-gray-500 bg-gray-100";
}

module.exports = {
    PostmasterToolsClient,
    getReputationColor,
    IpReputation
};