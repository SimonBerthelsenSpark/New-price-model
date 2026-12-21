# BC Estimering – fra analyse til user stories og pris

Upload en PDF eller indsæt et afsnit fra en analyse. AI'en nedbryder teksten i user stories med udgangspunkt i standard Business Central, vurderer hver story på 30 objektive kriterier, og appen beregner S/M/L og pris ud fra projektets priser.

## Sådan virker det
- **Projekter** har metadata (kunde, branche, BC-version, moduler), egne S/M/L-priser og et projektspecifikt opdrag.
- **Afsnit** gemmes pr. projekt med kildetekst og resultat, så du kan arbejde videre senere.
- **Opsætning** rummer metaprompten, de 30 kriterier (S/M/L-beskrivelse + vægt 1–3) og reglerne for S/M/L.
- **Størrelse**: point = vægt × niveau (S=1, M=2, L=3). S ≤ 10, M ≤ 24, ellers L. Ét L-kriterie løfter til mindst M, tre L-kriterier giver altid L. Alt kan rettes i Opsætning, og du kan overstyre størrelsen pr. story.
- Ændrer du priser eller kriterier, genberegnes alt med det samme.

## Opsætning (én gang)

### 1. Firebase
1. **Authentication → Sign-in method**: slå *Email/Password* til.
2. **Authentication → Users**: opret din bruger.
3. **Firestore Database**: opret databasen (production mode).
4. **Firestore → Rules**: indsæt indholdet af `firestore.rules` og skift `din@email.dk` ud med din e-mail.
5. **Authentication → Settings → Authorized domains**: tilføj dit Netlify-domæne (fx `new-price-model.netlify.app`).

### 2. Netlify
1. *Add new site → Import an existing project → GitHub* → vælg `SimonBerthelsenSpark/New-price-model`.
2. Build command: tom. Publish directory: `.`
3. **Site configuration → Environment variables**:

| Variabel | Værdi |
|---|---|
| `LLM_PROVIDER` | `azure` (standard), `openai` eller `anthropic` |
| `AZURE_OPENAI_ENDPOINT` | fx `https://mit-navn.openai.azure.com` |
| `AZURE_OPENAI_API_KEY` | nøglen |
| `AZURE_OPENAI_DEPLOYMENT` | navnet på din deployment, fx `gpt-4.1` |
| `AZURE_OPENAI_API_VERSION` | valgfri, standard `2024-10-21` |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | hvis `openai` |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | hvis `anthropic` |
| `ALLOWED_EMAILS` | valgfri, kommasepareret liste over e-mails, der må kalde AI'en |
| `LLM_MAX_TOKENS` | valgfri, standard 16000 |
| `LLM_TEMPERATURE` | valgfri (udelad for reasoning-modeller) |

4. Deploy. AI-kaldet kører som Edge Function på `/api/analyze` og streamer svaret, så lange analyser ikke rammer en timeout.

## Filer
- `index.html`, `style.css`, `app.js` – appen
- `defaults.js` – standard metaprompt, 30 kriterier, regler og priser
- `netlify/edge-functions/analyze.js` – login-tjek og kald til sprogmodellen
- `firestore.rules` – sikkerhedsregler til Firestore

## Data i Firestore
- `settings/global` – metaprompt, kriterier, regler, standardpriser
- `projects/{id}` – metadata, priser, samlet pris
- `projects/{id}/sections/{id}` – kildetekst, user stories, kriterier, begrundelser
