# GitHub App Setup

Bhargav Workspace uses a private GitHub App with installation access tokens (`octokit`). No personal access token is stored in the browser.

## 1. Register a Private GitHub App

1. Go to [GitHub Developer Settings -> GitHub Apps](https://github.com/settings/apps) -> **New GitHub App**.
2. Set:
   - **GitHub App name**: `bhargav-workspace-app` (must be globally unique on GitHub)
   - **Homepage URL**: `https://bhargav-workspace.vercel.app`
   - **Webhook**: Uncheck **Active** (not required)
3. Under **Repository permissions**, grant only the minimum required permissions:
   - **Metadata**: Read-only
   - **Contents**: Read and write
   - **Pull requests**: Read and write
   - **Issues**: Read and write
   - **Actions**: Read-only
   - **Checks**: Read-only (optional)
   - **Commit statuses**: Read-only (optional)
   - Leave **Administration**, **Workflows**, and **Secrets** set to **No access**.
4. Under **Where can this GitHub App be installed?**, choose **Only on this account**.
5. Click **Create GitHub App** and note the **App ID** (`GITHUB_APP_ID`).

## 2. Generate & Encode the Private Key

1. On the App settings page, scroll to **Private keys** -> **Generate a private key** (downloads a `.pem` file).
2. Base64-encode the `.pem` file (note: Base64 is encoding, **not** encryption — treat the value as a secret):
   - **PowerShell:** `[Convert]::ToBase64String([IO.File]::ReadAllBytes("path\to\app.private-key.pem"))`
   - **Linux/macOS:** `base64 -w 0 path/to/app.private-key.pem`
3. Store the single-line output in `GITHUB_APP_PRIVATE_KEY_BASE64`.

## 3. Install on Selected Repositories Only

1. On your GitHub App page, open **Install App** -> select `bhargav2006`.
2. Choose **Only select repositories** and pick the repositories you want to manage (do not grant access to repositories you want kept isolated unless desired).
3. Copy the numeric installation ID from the URL (`https://github.com/settings/installations/<INSTALLATION_ID>`) into `GITHUB_APP_INSTALLATION_ID`.
