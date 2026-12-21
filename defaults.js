// Standardværdier – bruges første gang og ved "Nulstil til standard" i Opsætning.
// Model: twoday "User story sizing" – størrelse ud fra observerbart scope, aldrig timer.
// 7 dimensioner vurderes Lav/Mellem/Høj. De 30 BC-kriterier er den konkrete evidens; hver hører til én dimension,
// og dimensionens niveau = det højeste niveau blandt dens kriterier.

export const SETTINGS_VERSION = 2;

export const DEFAULT_METAPROMPT = `Du er senior løsningsarkitekt og funktionel konsulent på Microsoft Dynamics 365 Business Central (SaaS, nyeste version) hos twoday.

Opdrag:
- Nedbryd den analyse eller det afsnit, du får, i konkrete og afgrænsede user stories, som kan leveres til fast pris hver for sig.
- Tag altid udgangspunkt i standard Business Central. Beskriv for hver story præcist hvilken standardfunktionalitet der dækker behovet (fx prislister, godkendelsesworkflows, varesporing, dimensioner, standard API v2.0, Power Automate-connector), og hvad der evt. mangler (fit/gap).
- Foreslå kun tilpasning (AL-udvikling), når standard + konfiguration ikke rækker. Foretræk events/extensions frem for indgreb i bogføringsrutiner.
- Nævn de BC-objekter der berøres (tabeller, sider, rapporter, codeunits), fx "Table ext. 18 Customer", "Page ext. 42 Sales Order".
- Del en story op, hvis den reelt dækker flere uafhængige leverancer. Saml ikke ubeslægtede ting.
- Skriv antagelser, hvor teksten er uklar, og list åbne spørgsmål til kunden.
- Vær konkret og kort. Skriv på dansk, men behold BC's engelske objekt- og feltnavne.`;

// De 7 observerbare dimensioner i BC-kontekst
export const DEFAULT_DIMENSIONS = [
  { id: "SURF", name: "Flader (UI & output)", LOW: "1 side, rapport eller output (fx felter på én side)", MID: "2–3 sider, rapporter eller outputs", HIGH: "4+ sider/rapporter eller ny tværgående rollerejse (fx nyt rollecenter)" },
  { id: "DATA", name: "Data", LOW: "Læser/opdaterer 1 eksisterende tabel", MID: "2–3 tabeller eller 1 ny tabel", HIGH: "Ny datamodel med relationer, felter gennem bogføring eller historik/audit" },
  { id: "LOGIC", name: "Forretningslogik", LOW: "Visning, opslag eller simpel validering", MID: "Flertrinsproces eller forgrenet beregning", HIGH: "Deterministisk regel-/beregningsmotor med sporbarhed eller indgreb i bogføring" },
  { id: "INTEG", name: "Integration", LOW: "Ingen eksterne systemer (evt. standard API, som andre selv læser)", MID: "BC læser fra et eksternt system", HIGH: "BC skriver til eksternt system eller tovejs synk/afstemning" },
  { id: "VERIF", name: "Verifikation", LOW: "Standard brugertest (UAT)", MID: "Formel paritetskontrol eller sign-off fra flere roller", HIGH: "Reguleret audit trail, statusgates/godkendelser eller ekstern sikkerhed" },
  { id: "NOVEL", name: "Afvigelse fra standard", LOW: "Standard BC eller genbrug af en kendt løsning/app", MID: "Udvider en kendt løsning med en ny variant", HIGH: "Helt ny løsning uden forbillede i standard eller tidligere leverancer" },
  { id: "DEPS", name: "Afhængigheder", LOW: "Selvstændig eller kun afhængig af grundopsætning", MID: "Afhænger af 1 story med udvikling", HIGH: "Afhænger af tredjepart eller flere stories med udvikling" },
];

// dimension: hvilken af de 7 dimensioner kriteriet er evidens for. "INFO" = påvirker ikke størrelsen, men giver advarsel.
export const DEFAULT_CRITERIA = [
  // Flader
  { id: "C01", dimension: "SURF", name: "Nye sider (pages)", LOW: "1 simpel List- eller Card-side", MID: "2–3 sider eller én med subpage", HIGH: "4+ sider eller Document/Worksheet med kompleks logik", active: true },
  { id: "C02", dimension: "SURF", name: "Page extensions", LOW: "Felter/actions på 1 side", MID: "Felter/actions på 2–3 sider", HIGH: "4+ sider eller nye factboxes/parts", active: true },
  { id: "C03", dimension: "SURF", name: "Rapporter & dokumenter", LOW: "Layoutjustering af 1 standardrapport (Word/Excel)", MID: "2–3 rapporter/layouts eller 1 ny rapport", HIGH: "Kompleks rapport med flere dataitems eller nye bilag på mange dokumenter", active: true },
  { id: "C04", dimension: "SURF", name: "Rollecenter, cues & KPI'er", LOW: "1–2 cues på eksisterende rollecenter", MID: "Ny part/headline eller cues på flere rollecentre", HIGH: "Nyt rollecenter/profil (ny rollerejse)", active: true },
  { id: "C05", dimension: "SURF", name: "Brugerflade & ergonomi", LOW: "Standard-UI med små justeringer", MID: "Særlige filtre, visninger, drill-downs", HIGH: "Dedikeret arbejdsflade eller wizard (NavigatePage) på tværs af roller", active: true },
  // Data
  { id: "C06", dimension: "DATA", name: "Nye tabeller", LOW: "Ingen nye tabeller", MID: "1 ny opsætnings- eller hjælpetabel", HIGH: "2+ nye tabeller med relationer eller nye posteringstabeller", active: true },
  { id: "C07", dimension: "DATA", name: "Table extensions / nye felter", LOW: "Felter på 1 tabel", MID: "Felter på 2–3 tabeller", HIGH: "Felter der skal flyde gennem bogføring (ordre → bogført → poster)", active: true },
  { id: "C08", dimension: "DATA", name: "Datamigrering & import", LOW: "Standard Configuration Package", MID: "Engangsimport med mapping/rensning", HIGH: "Gentagen import, transformation eller historik", active: true },
  { id: "C09", dimension: "DATA", name: "Datamængde & performance", LOW: "Lav volumen", MID: "Mellem volumen, behov for nøgler/SetLoadFields", HIGH: "Høj volumen, batch/job queue, performance-kritisk", active: true },
  { id: "C10", dimension: "DATA", name: "Beregnede felter", LOW: "1 FlowField", MID: "Flere FlowFields/CalcFormulas", HIGH: "Komplekse beregninger på tværs af mange tabeller", active: true },
  // Forretningslogik
  { id: "C11", dimension: "LOGIC", name: "Udvidelse af standardprocesser", LOW: "1–2 event subscribers uden sideeffekter", MID: "Flere events i én proces", HIGH: "Indgreb i bogføringsrutiner (Sales-Post, Item Jnl.-Post Line m.fl.)", active: true },
  { id: "C12", dimension: "LOGIC", name: "Ny forretningslogik", LOW: "Simpel validering", MID: "Ny codeunit med flertrins- eller forgrenet logik", HIGH: "Regelmotor med sporbarhed eller ny proces", active: true },
  { id: "C13", dimension: "LOGIC", name: "Pris, rabat & kostberegning", LOW: "Standard prislister med opsætning", MID: "Tilpasning af prisberegning via interface/events", HIGH: "Egen pris-/kostberegningsmotor", active: true },
  { id: "C15", dimension: "LOGIC", name: "Finans & dimensioner", LOW: "Opsætning af dimensioner/kontoplan", MID: "Automatisk dimension/kontering", HIGH: "Ændring i finansposteringer, afstemning, konsolidering", active: true },
  { id: "C16", dimension: "LOGIC", name: "Lager & logistik", LOW: "Standard lageropsætning", MID: "Varesporing, lokationer, simpel pluk", HIGH: "WMS (pluk/læg-på-lager), cross-dock, egne lagerprocesser", active: true },
  { id: "C17", dimension: "LOGIC", name: "Produktion & planlægning", LOW: "Opsætning af standard styklister/ruter", MID: "Tilpasning af produktionsordrer/styklister", HIGH: "Tilpasset planlægning/MRP eller kapacitet", active: true },
  { id: "C18", dimension: "LOGIC", name: "Sager, projekter & service", LOW: "Standard sager med opsætning", MID: "Udvidelse af sagsfakturering/WIP", HIGH: "Egen projektøkonomi eller ressourceplanlægning", active: true },
  { id: "C19", dimension: "LOGIC", name: "Selskaber, valuta & lande", LOW: "Ét selskab, få valutaer", MID: "Flere selskaber eller valutaer med særlige regler", HIGH: "Intercompany, konsolidering, lokale krav i flere lande", active: true },
  // Integration
  { id: "C20", dimension: "INTEG", name: "Eksterne systemer", LOW: "Ingen – eller data udstilles via standard API, som andre selv henter", MID: "BC henter data fra 1 eksternt system", HIGH: "BC sender til eksterne systemer eller 2+ systemer/middleware", active: true },
  { id: "C21", dimension: "INTEG", name: "API-type", LOW: "Standard API v2.0 / OData", MID: "Custom API page/query", HIGH: "Egen HttpClient-klient, OAuth, SOAP eller særlige formater", active: true },
  { id: "C22", dimension: "INTEG", name: "Retning & frekvens", LOW: "Ingen løbende udveksling", MID: "Envejs ind i BC (batch eller realtid)", HIGH: "Ud af BC eller tovejs synk med afstemning", active: true },
  { id: "C23", dimension: "INTEG", name: "Fejlhåndtering & logging", LOW: "Simpel fejlbesked", MID: "Logtabel og manuel genkørsel", HIGH: "Automatisk retry, kø, overvågning/alarmer", active: true },
  { id: "C24", dimension: "INTEG", name: "Power Platform & Copilot", LOW: "Standard connector/skabelon", MID: "Power Automate-flow eller Copilot Studio-agent der læser BC", HIGH: "Flows/agenter der skriver til BC eller andre systemer, eller Copilot-capability i BC", active: true },
  // Verifikation
  { id: "C14", dimension: "VERIF", name: "Godkendelser & statusgates", LOW: "Ingen godkendelse, eller standard workflow-skabelon med én godkender/beløbsgrænse", MID: "Flere godkendere/niveauer eller egne betingelser i standard workflow", HIGH: "Statusgates med egen logik eller regulerede godkendelseskrav", active: true },
  { id: "C27", dimension: "VERIF", name: "Rettigheder & sikkerhed", LOW: "Standard permission sets", MID: "Nyt permission set", HIGH: "Security filtering, feltniveau eller compliance-/revisionskrav", active: true },
  { id: "C28", dimension: "VERIF", name: "Test & accept", LOW: "Standard UAT", MID: "Paritetskontrol mod gammelt system eller sign-off fra flere roller", HIGH: "Reguleret audit trail eller omfattende regression på bogføring", active: true },
  // Nyhed
  { id: "C25", dimension: "NOVEL", name: "Dækning i standard BC", LOW: "Dækket af standard/konfiguration", MID: "Standardmønster udvidet med ny variant", HIGH: "Ikke dækket – første af sin slags", active: true },
  { id: "C26", dimension: "NOVEL", name: "ISV/AppSource-afhængighed", LOW: "Kendt app konfigureres", MID: "Kendt app udvides", HIGH: "Ukendt ISV eller flere apps skal udvides", active: true },
  // Afhængigheder
  { id: "C30", dimension: "DEPS", name: "Afhængigheder (indgående)", LOW: "Selvstændig, eller afhænger kun af grundopsætning/konfiguration i samme projekt", MID: "Afhænger af 1 anden story med udvikling eller af en intern part", HIGH: "Afhænger af tredjepart med egen tidsplan eller af flere stories med udvikling", active: true },
  // Info – påvirker ikke størrelsen
  { id: "C29", dimension: "INFO", name: "Kravklarhed", LOW: "Klart beskrevet og kan verificeres", MID: "Enkelte uafklarede punkter", HIGH: "Uklart – kræver workshop før størrelsen kan låses", active: true },
];

// Tier-regler (højeste bånd afgør – ikke gennemsnit).
// Hver størrelse har et interval for antal dimensioner på Høj og på Mellem, koblet med OG/ELLER.
// Reglerne tjekkes i rækkefølgen L → M → XS → S; første match vinder, ellers bruges fallback.
// stdOnly = reglen gælder kun stories, der er Standard eller Konfiguration.
// max = null betyder "ingen øvre grænse". on = false betyder, at betingelsen ignoreres.
export const DEFAULT_XS_TIER = { size: "XS", label: "Extra small", scope: "Ren opsætning", note: "Én enkeltstående standardfunktion der kun skal opsættes – ingen kode og ingen afhængigheder.",
  stdOnly: true, high: { on: true, min: 0, max: 0 }, op: "AND", mid: { on: true, min: 0, max: 0 } };
export const DEFAULT_BUNDLE = { xsMax: 2, sMax: 5 }; // konfigurationspakke: 1–2 standardfunktioner → XS, 3–5 → S, flere → M

export const DEFAULT_THRESHOLDS = {
  bundle: { ...DEFAULT_BUNDLE },
  tiers: [
    { ...DEFAULT_XS_TIER },
    { size: "S", label: "Small", scope: "Low scope", note: "Afgrænset, selvstændig funktionalitet der genbruger etablerede mønstre og standard UAT.",
      high: { on: true, min: 0, max: 0 }, op: "AND", mid: { on: true, min: 0, max: 1 } },
    { size: "M", label: "Medium", scope: "Core scope", note: "Komplet forretningsflow på tværs af flere entiteter, forgrenet logik eller læsende integration.",
      high: { on: true, min: 0, max: 0 }, op: "AND", mid: { on: true, min: 2, max: 3 } },
    { size: "L", label: "Large", scope: "High complexity", note: "Regel-/beregningsmotor, skrivende eller tovejs integration, ny datamodel eller reguleret gate.",
      high: { on: true, min: 1, max: null }, op: "OR", mid: { on: true, min: 4, max: null } },
  ],
  fallback: "L",
  split: { label: "Opdelingsregel", note: "Del op i S/M før build",
    high: { on: true, min: 3, max: null }, op: "OR", mid: { on: false, min: 6, max: null } },
};

export const DEFAULT_PRICES = { XS: 5000, S: 10000, M: 20000, L: 35000 };
