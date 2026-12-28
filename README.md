# Aurum Vault — 3D Medal Showcase & Tracker

An interactive 3D trophy room and medal tracker built with **React**, **TypeScript**, **Three.js**, **ONNX Runtime Web**, and **Firebase**. Upload front and back photos of your real medals (including DNG files or quick camera scans), extract their exact custom silhouette client-side, engrave or texture the reverse, customize custom V-ribbon strap text, and explore your collection inside atmospheric 3D museum environments.

## Features

- **Exact-Shape 3D Medal Sculpting**
  - Client-side background removal powered by **RMBG-1.4 ONNX** (`public/models/rmbg_q8.onnx` via `onnxruntime-web`) with interactive magic-wand, erase, restore, crop, and rotation touch-ups.
  - Supports **front + back** photos (including **DNG** decoding) or a **natural engraved metallic reverse** with selectable metal finishes and edge profiles.
  - Custom printed ribbon text wrapped cleanly onto 3D V-straps.
- **Interactive 3D Museum Stage (`ShowcaseStage3D`)**
  - **Three exhibition layouts:** *Display Rack* (adaptive 1×4 widescreen / 2×2 compact cabinet), *Hall of Fame* (curved plinth arc), and *Orbit Ring* (360° carousel).
  - **Multiple architectural themes** with custom lighting, dynamic cursor catchlights, volumetric hover/inspect spotlights, bloom, interactive 3D hotspots, `.glb` model export, and *Guided Tour* camera sweeps.
  - Responsive layout across desktop (`1024px–1440px+`), tablet (`768px`), and mobile (`375px–390px`).
- **Cloud Sync & Shareable Public Trophy Rooms**
  - Works out of the box locally with **IndexedDB** persistence and JSON vault import/export.
  - Optional **Google Sign-In** (Firebase Auth) and **Cloud Firestore** sync (`users/{uid}/medals`) with strict owner-only Firestore security rules (`firestore.rules`).
  - Publish a **read-only public 3D showcase link** at `/u/<your-handle>` (`ShareVaultModal`).

## Tech Stack

- **Frontend:** React 18, TypeScript, Vite 6, Lucide React
- **3D Engine:** Three.js (`WebGLRenderer`, `CSS2DRenderer`, `EffectComposer` / `UnrealBloomPass`, `GLTFExporter`)
- **AI Cutout (Client-Side):** `onnxruntime-web` (WASM) + local `rmbg_q8.onnx`
- **Backend / Auth / Hosting:** Firebase Auth, Cloud Firestore, Firebase Hosting, Netlify (`netlify.toml`)

## Local Development

### 1. Install dependencies

```bash
npm install
```

### 2. Configure Firebase environment variables

Copy `.env.example` to `.env.local` (gitignored) and fill in your Firebase Web App config:

```bash
cp .env.example .env.local
```

```env
VITE_FIREBASE_API_KEY=your_firebase_web_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id
```

> **Note:** The app gracefully falls back to local/demo mode if Firebase variables are omitted. For Google Sign-In, enable the Google provider in Firebase Authentication and authorize your localhost/production domains.

### 3. Run dev server & build

```bash
# Starts Vite dev server at http://localhost:8000
npm run dev

# Type-checks and builds production bundle into dist/
npm run build
```

## Deployment

### Netlify

This repository includes `netlify.toml` (`base = "."`, `command = "npm run build"`, `publish = "dist"`, SPA redirect rules, and COOP/WASM headers) and `public/_redirects`:

1. Connect the repository to Netlify or deploy via `netlify deploy --prod`.
2. Add your six `VITE_FIREBASE_*` keys under **Site configuration → Environment variables**.
3. Because Vite bundles `VITE_*` client keys into `dist/` for browser execution, add `SECRETS_SCAN_OMIT_KEYS` containing `VITE_FIREBASE_API_KEY,VITE_FIREBASE_AUTH_DOMAIN,VITE_FIREBASE_PROJECT_ID,VITE_FIREBASE_STORAGE_BUCKET,VITE_FIREBASE_MESSAGING_SENDER_ID,VITE_FIREBASE_APP_ID` (and lock your Firebase Web API key down with HTTP referrer + API restrictions in Google Cloud Console).
4. Add your deployed `.netlify.app` hostname under **Firebase Console → Authentication → Settings → Authorized domains**.

### Firebase Hosting & Firestore Rules

```bash
npm run build
npx -y firebase-tools@latest deploy --only hosting,firestore:rules
```
