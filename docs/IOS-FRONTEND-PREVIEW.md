# ShopGrade frontend-only iPhone preview

Run `scripts/shopgrade_ios_preview.py` in your iPhone Python IDE. It opens `http://127.0.0.1:8765/` automatically when the IDE supports opening the browser. No Mac, external service URL, Node.js, Docker, personal access token, or backend is required on the phone.

The repository must be public for anonymous downloading. CI exports actual anonymous storefront HTML from its compiled Next.js application, including all 2,000 product pages, category pagination, selected sorts, public policy and public login screens; also client JavaScript/CSS/fonts and public assets. After the ordinary tests and disposable database smoke tests pass, public main builds publish their exact commit-bound ZIP and SHA-256 metadata in the dedicated `frontend-preview` prerelease. Only this repository's workflow may update the public release assets. A private repository skips publication.

The Python viewer uses public Git ref data, checks main every ten seconds while running, and verifies size, SHA-256 and commit metadata before atomically replacing its cached frontend. The browser reloads on the next ten-second check. Building and downloading take additional time, so the previous verified UI stays visible until the new preview arrives. It uses a writable IDE temporary/cache directory rather than assuming iOS has a writable home folder.

This is a UI preview, not a deployed service. Client layout, menus, galleries and captured navigation use the existing storefront components. Uncaptured search/filter combinations, authentication, Grade inference, cart mutations, payment and orders require the actual backend. Unsupported actions fail closed. Account/admin views require authenticated state and are not captured. Existing product photos use their real source URLs and require internet. If iOS suspends your Python IDE in the background, localhost and refresh checks pause until the app resumes. Keep the IDE running in an in-app browser mode when available.

Run offline tests with `python3 scripts/test-frontend-preview.py`. The dedicated release can be regenerated from main with Actions → CI → Run workflow.
