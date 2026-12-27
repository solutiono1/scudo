# Legal checklist

Covers the take-home checker, December 27, 2026. This is an engineering checklist. No lawyer has reviewed it.

| | Item | How it is met |
|---|---|---|
| ✅ | Remove unsupported claims | Page and README audited. Older, unchecked claims moved to an archive. GitLab links fixed. Scudo never says "safe" |
| ✅ | Audit third-party SDKs | None used. Fonts, icons and services are in [THIRD-PARTY.md](../THIRD-PARTY.md) |
| ✅ | Check form consent | The box starts empty. The server refuses links and uploads without it (tested) |
| ✅ | Cookie notice | Shown on the first visit. Scudo sets no cookies (tested), so there is nothing to accept or refuse |
| ✅ | Terms | [`/terms`](../web/terms.html) |
| ✅ | Unsubscribe link in emails | Not needed: Scudo sends no email and asks for no address |
| ✅ | Data deletion requests | Delete button on your own reports, and automatic deletion after 30 days (both tested). Other requests go through GitHub issues |
| ✅ | Age consent for kids' data | You must confirm that you are 16 or older. This is a declaration, not proof of age |
| ✅ | Cookie policy | [`/cookies`](../web/cookies.html) |
| ✅ | Remove fake reviews | There are none, and no invented numbers or customer logos |

Look at this again before adding accounts, email, analytics or payments. Before a wide public launch: have a lawyer read the policies, and add a private contact address.
