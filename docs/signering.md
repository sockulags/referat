# Signering av Referat för Windows

**Inför första signerade versionen** behöver ansvarig utgivare godkänna kostnaden,
genomföra identitetskontrollen och skydda signeringsmiljön. Det finns ännu inget
bekräftat utgivarnamn att jämföra med. Äldre versioner kan vara osignerade eller
självsignerade. Varken namnet på GitHub-kontot eller det gamla certifikatet för
Lucas Skog är bevis för den nya utgivarens identitet.

## Val och kostnad

Vi har valt [Microsoft Artifact Signing, Public Trust](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart).
Microsoft förvaltar nyckeln och kan ge ett enskilt releasejobb kortvarig behörighet
via GitHub OIDC. electron-builder kan signera både app och NSIS-paket i rätt ordning.
Tjänsten används vid bygget. Den får inga mötesdata och kräver inget Azure-konto av
användaren.

- [Basic](https://azure.microsoft.com/en-us/pricing/details/artifact-signing/) kostar
  enligt listan 9,99 USD per månad för 5 000 signaturer och 0,005 USD per ytterligare
  signatur. Ett bygge använder flera signaturer. Kontrollera lokalt pris, skatt,
  aktuella villkor och behörighet före beställning.
- I Sverige krävs en organisation som Microsoft kan verifiera. Förbered registrerat
  namn, organisationsnummer, adress, webbplats, en representant med personlig
  e-postadress på organisationens domän och eventuella styrkande handlingar.
  Enskilda utvecklare kan enligt Microsoft bara valideras som privatpersoner i USA
  eller Kanada. Saknas en behörig utgivare behöver leverantörsvalet omprövas.
- [SignPath Foundation](https://signpath.org/terms) kan vara kostnadsfritt för
  godkända projekt. Då står stiftelsen som utgivare. Kraven på öppna licenser
  för alla ingående komponenter kräver en separat bedömning, bland annat av
  Claude Agent SDK. Vi utgår inte från ett godkännande.
- Ett självsignerat certifikat kräver att användaren själv etablerar förtroende.
  En lokal certifikatfil skulle dessutom kräva hantering av långlivade nycklar.

## Innan signering kan aktiveras

1. Skapa efter godkännande ett Azure-konto för Artifact Signing, genomför **Public
   Trust**-valideringen och skapa en certifikatprofil. Kontrollera förhandsvisningen
   mot utgivarens registrerade uppgifter. Använd en separat identitet för bygget.
   Ge den enbart rollen [Artifact Signing Certificate Profile Signer](https://learn.microsoft.com/en-us/azure/artifact-signing/tutorial-assign-roles)
   på den valda profilen.
2. Skydda `main` och taggarna `v*` i GitHub. Skapa miljön `windows-signing` med
   enbart versionstaggar som tillåtna referenser, obligatorisk granskning och
   förbud mot eget godkännande. Granska den faktiska committen, arbetsflödet,
   beroendena och versionsnumret före varje godkännande. Utan dessa regler får
   miljön inte kopplas till Azure.
3. Konfigurera federering från `https://token.actions.githubusercontent.com` med
   målgruppen `api://AzureADTokenExchange` och exakt subjekt
   `repo:sockulags/referat:environment:windows-signing`. Använd miljövariablerna
   i GitHub Actions enligt tabellen. Lägg ingen privat nyckel eller klienthemlighet
   i repot, bygget eller den installerade appen.

| GitHub Actions-variabel                                       | Nivå  | Innehåll                                                                                                                                                           |
| ------------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | Miljö | Identiteten för Azure-inloggning                                                                                                                                   |
| `SIGNING_ENDPOINT`                                            | Miljö | [Regionens adress](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations), exempelvis `https://neu.codesigning.azure.net/`          |
| `SIGNING_ACCOUNT`, `SIGNING_PROFILE`                          | Miljö | Signeringskontots och profilens namn                                                                                                                               |
| `WINDOWS_PUBLISHER`                                           | Repo  | Utgivarens fullständiga, oberoende kontrollerade certifikatssubjekt så som Windows visar `SignerCertificate.Subject`, inklusive CN och övriga fält i exakt ordning |

Kontrollera det exakta värdet mot den godkända profilen och det utfärdade certifikatet.
Publicera det i installationsguiden och versionsinformationen före distribution.
Använd aldrig enbart visningsnamnet och härled aldrig det förväntade värdet automatiskt
från filen som ska granskas.

## Vad ett bygge gör

- `npm run build:win` och manuell körning av **Release build** ger en osignerad
  förhandsversion utan automatiska Windows-uppdateringar. Distribuera den aldrig
  som signerad release. PR- och main-tester får ingen signeringsbehörighet.
- Bara en push av en stabil tagg `vX.Y.Z` för rätt version i `package.json` på en
  commit i `main` i `sockulags/referat` går vidare till miljön. Bara signeringsjobbet
  har `id-token: write`. Azure-inloggningen ger byggverktyget åtkomst via Azure CLI.
- electron-builder använder sin TrustedSigning-integration för SHA-256 och RFC 3161.
  Windows kontrollerar Authenticode, giltighet, exakt utgivare och tidsstämpel på
  `referat.exe` och `referat-setup.exe`. Windows SDK:s SignTool kör dessutom
  `verify /pa /all /tw`. Även en varning stoppar jobbet. Kontrollera att
  `app-update.yml` innehåller rätt utgivare och att `latest.yml` pekar på slutfilen
  med rätt SHA-512 och storlek. En blockkarta måste finnas.
- Två separata Windows-jobb utan signeringsbehörighet kontrollerar installeraren
  före körning och den installerade appen efter ren installation respektive
  uppgradering från en lokal testversion (0.0.1). Om ett steg misslyckas är
  kandidaten underkänd även om den redan finns som artefakt. Ingen automatisk
  publicering eller osignerad reservväg finns för en versionstagg.
- Vid en senare, separat godkänd publicering ska alla kontroller vara gröna.
  Använd samma kandidats `referat-setup.exe`, `referat-setup.exe.blockmap` och
  `latest.yml` utan ändringar. De lokala AI-komponenterna har ett separat byggflöde
  och ingår inte i denna signeringskontroll.

## Installation och uppdatering

Se [installationsguiden](../wiki-content/Installation.md) för kontroll i Windows.
Vid övergång från en äldre version som saknar utgivarkontroll bör användaren själv
hämta och kontrollera den första signerade installeraren före installation. Ändringar
i ny kod skyddar inte redan installerade versioner retroaktivt.

Signerade byggen använder electron-updaters kontroll vid hämtning och kontrollerar
även den slutliga filen med Windows PowerShell före omstart eller tyst installation
vid avslut. Även en cachad fil måste vara giltig, tidsstämplad och ha samma
certifikatssubjekt. Om kontrollen inte kan utföras avbryts uppdateringen. En ny
certifikatnyckel med samma subjekt fungerar. Byte av juridisk utgivare eller ändring
av subjektet kräver en planerad övergång eller en manuellt kontrollerad installation.

## Verifiering före första distribution

- Kör `npm test`, `node --test scripts/windows-release.test.cjs` och
  `pwsh -NoProfile -File scripts/test-authenticode.ps1`. Dessa tester behöver
  varken tjänst, certifikat eller API-nycklar.
- CI använder även en tidsstämplad Node-binär för att prova Windows verktyg och
  avvisar en osignerad testinstallerare. Två lokala NSIS-byggen från samma källkod
  provar ren installation och versionsbyte med `--updated /S` på en tom maskin.
- Första gången tjänsten används måste signering, tidsstämpel och båda
  installationsjobben verifieras med den riktiga profilen. Kontrollera även
  egenskaperna på en ren Windows-dator enligt guiden. Vid nästa signerade version
  ska en testinstallation av den första versionen hämta och installera den nya via
  uppdateraren. Kontrollera att möten och inställningar finns kvar. NSIS-testet
  ensamt täcker inte hämtningen från GitHub eller bytet mellan två betrodda versioner.

Windows SmartScreen kan fortfarande visa en varning. En giltig signatur styrker
utgivarens identitet och att den signerade filen är oförändrad. Ryktet hos
SmartScreen bedöms separat.
