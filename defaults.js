// Standardværdier – bruges første gang og ved "Nulstil til standard" i Opsætning.

export const DEFAULT_METAPROMPT = `Du er senior løsningsarkitekt og funktionel konsulent på Microsoft Dynamics 365 Business Central (SaaS, nyeste version) hos twoday.

Opdrag:
- Nedbryd den analyse eller det afsnit, du får, i konkrete og afgrænsede user stories, som et udviklingsteam kan estimere og levere hver for sig.
- Tag altid udgangspunkt i standard Business Central. Beskriv for hver story præcist hvilken standardfunktionalitet der dækker behovet (fx prislister, godkendelsesworkflows, varesporing, dimensioner, standard API v2.0, Power Automate-connector), og hvad der evt. mangler (fit/gap).
- Foreslå kun tilpasning (AL-udvikling), når standard + konfiguration ikke rækker. Foretræk events/extensions frem for indgreb i bogføringsrutiner.
- Nævn de BC-objekter der berøres (tabeller, sider, rapporter, codeunits), fx "Table ext. 18 Customer", "Page ext. 42 Sales Order".
- Del en story op, hvis den reelt dækker flere uafhængige leverancer. Saml ikke ubeslægtede ting.
- Skriv antagelser, hvor teksten er uklar, og list åbne spørgsmål til kunden.
- Vær konkret og kort. Skriv på dansk, men behold BC's engelske objekt- og feltnavne.`;

// level-beskrivelser: hvad kendetegner en lille (S), mellem (M) eller stor (L) påvirkning på kriteriet.
// weight 1–3: hvor meget kriteriet tæller. Point = vægt × niveau (S=1, M=2, L=3).
export const DEFAULT_CRITERIA = [
  { id: "C01", category: "GUI", name: "Nye sider (pages)", S: "1 simpel List- eller Card-side", M: "2–3 sider eller én med subpage", L: "4+ sider eller Document/Worksheet med kompleks logik", weight: 2, active: true },
  { id: "C02", category: "GUI", name: "Page extensions", S: "Få felter/actions på 1 side", M: "Felter/actions på 2–4 sider", L: "5+ sider eller nye factboxes/parts", weight: 1, active: true },
  { id: "C03", category: "GUI", name: "Rapporter & dokumenter", S: "Layoutjustering af standardrapport (Word/Excel)", M: "Ny simpel rapport eller report extension", L: "Kompleks rapport med flere dataitems/beregninger eller nye bilag på mange dokumenter", weight: 2, active: true },
  { id: "C04", category: "GUI", name: "Rollecenter, cues & KPI'er", S: "1–2 cues på eksisterende rollecenter", M: "Ny part/headline eller flere cues", L: "Nyt rollecenter/profil", weight: 1, active: true },
  { id: "C05", category: "GUI", name: "Brugerflade & ergonomi", S: "Standard-UI med små justeringer", M: "Særlige filtre, visninger, drill-downs", L: "Dedikeret arbejdsflade eller wizard (NavigatePage)", weight: 1, active: true },
  { id: "C06", category: "Data", name: "Nye tabeller", S: "1 simpel opsætningstabel", M: "2–3 tabeller", L: "4+ tabeller eller nye posteringstabeller", weight: 2, active: true },
  { id: "C07", category: "Data", name: "Table extensions / nye felter", S: "1–5 felter på én tabel", M: "6–15 felter eller flere tabeller", L: "Felter der skal flyde gennem bogføring (ordre → bogført → poster)", weight: 2, active: true },
  { id: "C08", category: "Data", name: "Datamigrering & import", S: "Standard Configuration Package", M: "Engangsimport med mapping/rensning", L: "Gentagen import, transformation eller historik", weight: 2, active: true },
  { id: "C09", category: "Data", name: "Datamængde & performance", S: "Lav volumen", M: "Mellem volumen, behov for nøgler/SetLoadFields", L: "Høj volumen, batch/job queue, performance-kritisk", weight: 2, active: true },
  { id: "C10", category: "Data", name: "Beregnede felter", S: "1 FlowField", M: "Flere FlowFields/CalcFormulas", L: "Komplekse beregninger på tværs af tabeller", weight: 1, active: true },
  { id: "C11", category: "Logik", name: "Udvidelse af standardprocesser", S: "1–2 event subscribers uden sideeffekter", M: "Flere events i én proces", L: "Indgreb i bogføringsrutiner (Sales-Post, Item Jnl.-Post Line m.fl.)", weight: 3, active: true },
  { id: "C12", category: "Logik", name: "Ny forretningslogik", S: "Simpel validering", M: "Ny codeunit med afgrænset regelsæt", L: "Omfattende regelmotor eller ny proces", weight: 3, active: true },
  { id: "C13", category: "Logik", name: "Pris, rabat & kostberegning", S: "Standard prislister med opsætning", M: "Tilpasning af prisberegning via interface/events", L: "Egen pris-/kostberegningsmotor", weight: 3, active: true },
  { id: "C14", category: "Logik", name: "Godkendelser & workflows", S: "Standard BC workflow-skabelon", M: "Nyt workflow-event/response", L: "Flertrins-godkendelse med egen logik", weight: 2, active: true },
  { id: "C15", category: "Domæne", name: "Finans & dimensioner", S: "Opsætning af dimensioner/kontoplan", M: "Automatisk dimension/kontering", L: "Ændring i finansposteringer, afstemning, konsolidering", weight: 2, active: true },
  { id: "C16", category: "Domæne", name: "Lager & logistik", S: "Standard lageropsætning", M: "Varesporing, lokationer, simpel pluk", L: "WMS (pluk/læg-på-lager), cross-dock, egne lagerprocesser", weight: 2, active: true },
  { id: "C17", category: "Domæne", name: "Produktion & planlægning", S: "Opsætning af standard styklister/ruter", M: "Tilpasning af produktionsordrer/styklister", L: "Tilpasset planlægning/MRP eller kapacitet", weight: 2, active: true },
  { id: "C18", category: "Domæne", name: "Sager, projekter & service", S: "Standard sager med opsætning", M: "Udvidelse af sagsfakturering/WIP", L: "Egen projektøkonomi eller ressourceplanlægning", weight: 2, active: true },
  { id: "C19", category: "Domæne", name: "Selskaber, valuta & lande", S: "Ét selskab, få valutaer", M: "Flere selskaber eller valutaer med særlige regler", L: "Intercompany, konsolidering, lokale krav i flere lande", weight: 2, active: true },
  { id: "C20", category: "Integration", name: "Antal eksterne systemer", S: "Filudveksling med 1 system", M: "1 system via API", L: "2+ systemer eller middleware", weight: 3, active: true },
  { id: "C21", category: "Integration", name: "API-type", S: "Standard API v2.0 / OData", M: "Custom API page/query", L: "Egen HttpClient-klient, OAuth, SOAP eller særlige formater", weight: 2, active: true },
  { id: "C22", category: "Integration", name: "Retning & frekvens", S: "Envejs, batch/manuel", M: "Tovejs batch eller envejs realtid", L: "Tovejs realtid/event-drevet", weight: 2, active: true },
  { id: "C23", category: "Integration", name: "Fejlhåndtering & logging", S: "Simpel fejlbesked", M: "Logtabel og manuel genkørsel", L: "Automatisk retry, kø, overvågning/alarmer", weight: 2, active: true },
  { id: "C24", category: "Platform", name: "Power Platform & Copilot", S: "Standard connector/skabelon", M: "Power Automate-flow eller simpel Copilot Studio-agent", L: "Flere flows/agenter eller Copilot-capability i BC", weight: 2, active: true },
  { id: "C25", category: "Standard", name: "Dækning i standard BC", S: "Dækket af standard/konfiguration", M: "Delvist dækket, mindre tilpasning", L: "Ikke dækket – ny udvikling", weight: 2, active: true },
  { id: "C26", category: "Standard", name: "ISV/AppSource-afhængighed", S: "Én kendt app konfigureres", M: "Én app skal udvides", L: "Flere apps eller ukendt ISV skal udvides", weight: 2, active: true },
  { id: "C27", category: "Kvalitet", name: "Rettigheder & sikkerhed", S: "Standard permission sets", M: "Nyt permission set", L: "Security filtering, feltniveau eller compliance-krav", weight: 1, active: true },
  { id: "C28", category: "Kvalitet", name: "Test", S: "Manuel test", M: "Testcodeunits for kernelogik", L: "Omfattende automatiseret test/regression på bogføring", weight: 1, active: true },
  { id: "C29", category: "Proces", name: "Kravklarhed", S: "Klart beskrevet med acceptkriterier", M: "Enkelte uafklarede punkter", L: "Uklart – kræver workshop/analyse", weight: 2, active: true },
  { id: "C30", category: "Proces", name: "Afhængigheder", S: "Mindre intern afhængighed", M: "Afhænger af 1 anden story eller part", L: "Flere afhængigheder eller tredjepart med egen tidsplan", weight: 1, active: true },
];

// Point-grænser og regler for S/M/L
export const DEFAULT_THRESHOLDS = {
  sMax: 10,        // point ≤ sMax  → S
  mMax: 24,        // point ≤ mMax  → M, ellers L
  minMIfAnyL: true, // ét kriterie på L-niveau → mindst M
  lCountForL: 3,   // så mange kriterier på L-niveau → altid L
  splitAbove: 45,  // flere point end dette → anbefal opdeling
};

export const DEFAULT_PRICES = { S: 7500, M: 22500, L: 52500 };
