# Postmaster Insights - Node.js Version

A comprehensive dashboard for monitoring Google Postmaster Tools data, converted from Python Flask to Node.js.

## Features

- 🔐 OAuth2 authentication with Google
- 📊 Real-time domain reputation monitoring
- 📈 Historical data visualization with Chart.js
- 🎯 Custom domain watchlist
- 💾 API response caching (15 minutes)
- 🌙 Modern dark theme UI with glassmorphism

## Prerequisites

- Node.js 16+ and npm
- Google Cloud Project with Gmail Postmaster Tools API enabled
- OAuth 2.0 credentials (`client_secret.json`)

## Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd postmaster-insights-nodejs
```

2. Install dependencies:
```bash
npm install
```

3. Create a `.env` file (optional):
```bash
cp .env.example .env
```

4. Configure environment variables in `.env`:
```
FLASK_SECRET_KEY=your-super-secret-key-here
PORT=3000
```

## Getting Google API Credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project or select an existing one
3. Enable the **Gmail Postmaster Tools API**
4. Go to **Credentials** → **Create Credentials** → **OAuth 2.0 Client ID**
5. Choose **Web application**
6. Add authorized redirect URIs:
   - `http://localhost:3000/oauth2callback` (for development)
   - Your production URL + `/oauth2callback`
7. Download the credentials as `client_secret.json`

## Running the Application

### Development mode (with auto-restart):
```bash
npm run dev
```

### Production mode:
```bash
npm start
```

The application will be available at `http://localhost:3000`

## Usage

1. **Upload Credentials**: On the login page, upload your `client_secret.json` file
2. **Sign In**: Click "Sign in with Google" and authorize the application
3. **Custom Domains**: Add your domains to monitor on the Custom List page
4. **View Metrics**: Navigate between Single Domain and Custom List views

## Project Structure

```
.
├── app.js                      # Main Express server
├── google_oauth.js             # OAuth authentication logic
├── postmaster_api.js           # Google Postmaster API client
├── sheets_sync.js              # Google Sheets integration (optional)
├── package.json                # Node.js dependencies
├── static/
│   └── style.css              # Custom styles
└── templates/
    ├── login.ejs              # Login page
    ├── single_domain.ejs      # Single domain dashboard
    └── custom_list.ejs        # Custom domain watchlist
```

## API Endpoints

- `GET /` - Home redirect
- `GET /login` - Login page
- `POST /login` - Upload credentials
- `GET /auth` - Initiate OAuth flow
- `GET /oauth2callback` - OAuth callback
- `GET /logout` - Logout
- `GET /domain` - Single domain page
- `GET /custom` - Custom domains page
- `POST /custom` - Update custom domains
- `GET /custom/clear` - Clear custom domains
- `GET /api/domains` - List verified domains
- `GET /api/stat/:domain` - Get latest stats for domain
- `GET /api/historical_stats/:domain` - Get historical data
- `GET /api/custom_domain_data/:domain_name` - Get custom domain data

## Key Differences from Flask Version

1. **Templating**: Changed from Jinja2 to EJS
2. **Session Management**: Using `express-session` instead of Flask sessions
3. **File Uploads**: Using `express-fileupload` instead of Flask's request.files
4. **Async/Await**: All API calls use async/await pattern
5. **Middleware**: Express middleware pattern for authentication
6. **OAuth**: Using `googleapis` npm package for OAuth2

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | Server port | `3000` |
| `FLASK_SECRET_KEY` | Session secret key | Random string |
| `NODE_ENV` | Environment mode | `development` |

## Caching

API responses are cached for 15 minutes to reduce API calls and improve performance. The cache key is based on domain name and date range.

## Development

To modify the application:

1. **Backend changes**: Edit `app.js`, `postmaster_api.js`, or `google_oauth.js`
2. **Frontend changes**: Edit EJS templates in `templates/` or `static/style.css`
3. **Restart**: The dev server (`npm run dev`) will auto-restart on file changes

## Troubleshooting

**Session expired errors**: Re-upload your `client_secret.json` and sign in again

**No data available**: Postmaster data is delayed by 2+ days. Try checking historical data

**Authentication errors**: Verify your OAuth credentials and redirect URIs in Google Cloud Console

**Port already in use**: Change the `PORT` in `.env` file

## Production Deployment

For production deployment:

1. Set `NODE_ENV=production`
2. Use a strong `FLASK_SECRET_KEY`
3. Enable HTTPS and set `cookie: { secure: true }` in session config
4. Use a process manager like PM2:
```bash
npm install -g pm2
pm2 start app.js --name postmaster-insights
```

## License

MIT License

## Credits

Converted from Python Flask to Node.js while maintaining all original functionality.