const { google } = require('googleapis');

class SheetsSync {
    constructor(credentials, spreadsheetId) {
        this.credentials = credentials;
        this.spreadsheetId = spreadsheetId;
        
        if (!this.spreadsheetId) {
            console.warn("SHEETS_SPREADSHEET_ID is not set. Google Sheets sync will be disabled.");
            this.service = null;
            return;
        }

        try {
            this.service = google.sheets({ 
                version: 'v4', 
                auth: this.credentials 
            });
            console.log(`Google Sheets service initialized for spreadsheet ID: ${spreadsheetId}`);
        } catch (error) {
            console.error(`Failed to initialize Google Sheets service: ${error}`);
            this.service = null;
        }
    }

    async _getSheetHeaders() {
        if (!this.service) {
            return null;
        }
        
        try {
            const response = await this.service.spreadsheets.values.get({
                spreadsheetId: this.spreadsheetId,
                range: '1:1'
            });
            
            const values = response.data.values || [];
            if (values.length > 0) {
                return values[0];
            }
            return null;
        } catch (error) {
            if (error.message && error.message.includes('invalid_grant')) {
                console.error(`Authentication refresh failed while getting sheet headers: ${error}`);
            } else {
                console.error(`Error fetching sheet headers: ${error}`);
            }
            return null;
        }
    }

    async pushRow(data) {
        if (!this.service || !this.spreadsheetId) {
            console.log("Google Sheets sync is disabled or service not available.");
            return false;
        }

        const headers = await this._getSheetHeaders();
        if (!headers) {
            console.error("Could not retrieve sheet headers. Cannot push data.");
            return false;
        }

        // Prepare the row data in the correct order based on headers
        const rowValues = headers.map(header => {
            const value = data[header];
            return value !== null && value !== undefined ? String(value) : '';
        });

        const body = {
            values: [rowValues]
        };

        try {
            const response = await this.service.spreadsheets.values.append({
                spreadsheetId: this.spreadsheetId,
                range: 'A1',
                valueInputOption: 'USER_ENTERED',
                insertDataOption: 'INSERT_ROWS',
                resource: body
            });
            
            console.log(`Successfully pushed row to Google Sheet: ${response.data.updates.updatedRange}`);
            return true;
        } catch (error) {
            if (error.message && error.message.includes('invalid_grant')) {
                console.error(`Authentication refresh failed while pushing row to sheet: ${error}`);
            } else {
                console.error(`Error pushing row to Google Sheet: ${error}`);
            }
            return false;
        }
    }
}

module.exports = SheetsSync;