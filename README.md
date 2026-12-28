# EduBridge Africa

An early-stage platform to help African students apply to universities abroad.

## Status
- Backend (Express, PostgreSQL, OpenAI GPT-4o mini): accounts, student profiles, university browsing, application tracking, admission estimates, matching and essay feedback.
- Frontend (`frontend/index.html`): a demo, not yet connected to the backend.
- No seed data for universities is included as a script.

AI results are estimates, not admission guarantees.

## Setup
Needs Node.js 18+, PostgreSQL 14+ and an OpenAI API key.

```bash
createdb -U postgres edubridge
psql -U postgres -d edubridge -f backend/config/schema.sql
cd backend
cp .env.example .env   # fill in your values
npm install
npm run dev
```

## Contributing
Issues and pull requests are welcome. A good first task is connecting the frontend to the API.

## License
MIT
