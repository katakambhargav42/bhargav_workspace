# Google OAuth Setup

Bhargav Workspace restricts access to a single verified Google account configured via `ADMIN_EMAIL` (and optionally `ADMIN_GOOGLE_SUB`).

## 1. Create Google Cloud OAuth Credentials

1. Open [Google Cloud Console](https://console.cloud.google.com/) and select or create a project.
2. Navigate to **APIs & Services -> OAuth consent screen**.
   - Choose **External** (or Internal if using Google Workspace) and fill in App Name (`Bhargav Workspace`) and your support email.
   - While in **Testing** publishing status, add your personal Google email under **Test users** (or publish the app for your personal account).
   - Required scopes: `openid`, `email`, `profile`.
3. Navigate to **APIs & Services -> Credentials -> Create Credentials -> OAuth client ID**.
   - Application type: **Web application**.
   - Name: `Bhargav Workspace`.
4. Add **Authorized JavaScript origins**:
   - `http://localhost:3000`
   - `https://bhargav-workspace.vercel.app` (replace if Vercel assigns a different domain)
5. Add **Authorized redirect URIs**:
   - `http://localhost:3000/api/auth/callback/google`
   - `https://bhargav-workspace.vercel.app/api/auth/callback/google`
6. Copy the **Client ID** (`AUTH_GOOGLE_ID`) and **Client Secret** (`AUTH_GOOGLE_SECRET`).

## 2. Bind Owner Account & Enable 2-Step Verification

- Set `ADMIN_EMAIL` to your exact Google account email.
- Enable **Google 2-Step Verification** on your Google account under [Google Account Security](https://myaccount.google.com/security).
- After your first login, inspect your `users` row in D1 (or `/settings/security`) and optionally set `ADMIN_GOOGLE_SUB` to your immutable Google OIDC `sub` identifier for strict subject binding.
