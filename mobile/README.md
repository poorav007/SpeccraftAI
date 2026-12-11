# SpecCraft AI — API Swipe Mobile Reviewer (Phase 6M)

Expo React Native companion for cross-device API change review using the shared `speccraft.review_package` / `speccraft.review_decisions` v1 contract.

## Desktop ↔ Mobile Manual Review Workflow

1. On desktop **Change Review**, run a comparison and click **Review on mobile** to create a local review session and copy/download the Review Package JSON.
2. In **API Swipe** (`Inbox` → **Import Review Package**), paste the Review Package JSON (or tap **Try Demo** for an isolated sample deck).
3. Review each atomic change (`Request changes` with required reason, `Defer`, or `Approve` with explicit risk acknowledgement + rationale for breaking/potentially breaking/unknown changes).
4. Open **Summary** → **Export Decisions JSON**, copy the bundle back to desktop **Change Review** → **Import Decisions JSON**, preview conflicts/staleness, and click **Confirm & Save Decisions**.

## Quickstart on a Real Phone

```powershell
cd ..\mobile
npm install
npx expo start
```

- Optional **Settings** allow switching Dark/Light Scalar neutral theme and setting a Backend/LAN URL for bounded **Ask AI Assistant** explanations inside change details.
