# 🚀 Highlight Bot (TypeScript Edition) v1.0.1

A powerful, AI-enhanced Discord notification bot rewritten in TypeScript for better reliability and performance.

## ✨ Features
- **Type Safety**: Built with TypeScript for a more robust codebase.
- **AI Filtering**: Uses Google Gemini to filter notifications based on your specific context.
- **Privacy First**: Built-in permission checks ensure you only get notified for channels you can see.
- **Expanded Support**: Handles Announcement, Voice, Forum, and Media channels.

## 🛠 Commands
- `/keyword add`: Track a new keyword.
- `/keyword remove`: Stop tracking a keyword (with autocomplete).
- `/keyword list`: View your tracked keywords.
- `/settings`: Manage snoozing and ignored channels.
- `/status`: Check bot health.

## ⚙️ Setup
1. Clone the repo.
2. `npm install`
3. Create a `.env` file with `TOKEN` and `GEMINI_API_KEY`.
4. `npm run build`
5. `npm start` (or `npm run dev` for development)

## 📝 Changelog

### v1.0.1
- Add clickable message link to highlight notifications for easier navigation
