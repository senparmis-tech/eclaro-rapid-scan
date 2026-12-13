# Eclaro Rapid Scan — Android App (Expo + TypeScript)

## Quick Test on Your Android Phone (Expo Go)
1. Install **Expo Go** from the Google Play Store on your Android phone.
2. Connect your phone and PC to the same Wi-Fi network.
3. Run:
   ```powershell
   cd mobile
   npm install
   npx expo start
   ```
4. Scan the QR code with **Expo Go** on your Android phone.
5. Open the **Settings** tab in the app, paste your Google Apps Script Web App URL & `API_SECRET`, and tap **Test Connection**.

## Build an Installable Android `.apk` (For 3–5 Staff Phones)
Using Expo EAS Build (free tier available):
```powershell
npm install -g eas-cli
eas login
cd mobile
eas build -p android --profile preview
```
Download the generated `.apk` link directly on each staff Android phone to install.

## Push Wireless (OTA) Updates Without Reinstalling the `.apk`
Once the app is configured with EAS (`eas update:configure`), push future UI/bug fixes directly to all installed phones:
```powershell
cd mobile
eas update --branch preview --message "Update form or UI"
```
Staff phones automatically download the update the next time they open the app.
