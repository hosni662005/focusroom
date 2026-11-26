# FocusRoom

FocusRoom est une application web de coworking Pomodoro en direct : un hôte crée une salle, pilote un minuteur Pomodoro synchronisé, attribue des tâches privées, échange dans le chat et peut visualiser l’écran des participants après consentement explicite.

## Structure du projet

```
promodoro/
├── supabase/
│   └── migrations/001_focusroom_schema.sql  # Schéma PostgreSQL + règles RLS
├── backend/                                 # Serveur Express + Socket.IO + LiveKit SDK
│   ├── src/
│   │   ├── config.js
│   │   ├── livekit.js
│   │   ├── permissions.js
│   │   ├── routes.js
│   │   ├── server.js
│   │   ├── socketHandlers.js
│   │   ├── store.js
│   │   ├── supabase.js
│   │   └── timer.js
│   ├── tests/
│   └── .env.example
├── frontend/                                # Application React + Vite (TypeScript)
│   ├── src/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── lib/
│   │   └── types/
│   └── .env.example
├── AGENTS.md
└── README.md
```

## Prérequis

- Node.js ≥ 20 et npm ≥ 10
- Un projet **Supabase** (Auth e-mail/mot de passe + Google OAuth + base PostgreSQL)
- Un projet **LiveKit Cloud** (WebRTC vidéo, audio, partage d’écran)

## 1. Base de données Supabase

1. Dans votre tableau de bord Supabase, ouvrez **SQL Editor** et exécutez `supabase/migrations/001_focusroom_schema.sql`.
2. Dans **Authentication → Providers**, activez **Email** et (facultatif) **Google**.

## 2. Backend (`backend/`)

```powershell
cd backend
npm install
copy .env.example .env   # Renseignez vos clés Supabase et LiveKit (ne jamais commiter .env)
npm run dev              # Démarre Express + Socket.IO sur http://localhost:3001
```

Vérification :

- Tests automatisés : `npm test`
- Lint : `npm run lint`
- Santé serveur : `http://localhost:3001/health`

## 3. Frontend (`frontend/`)

```powershell
cd frontend
npm install
copy .env.example .env   # Renseignez VITE_API_URL, VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
npm run dev              # Démarre Vite sur http://localhost:5173
```

Vérification :

- Lint : `npm run lint`
- Build production (`tsc` + Vite) : `npm run build`
