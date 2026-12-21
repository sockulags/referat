// All user-facing UI copy, centralized (Swedish now, prepares for i18n later).
// Tone: warm klarspråk — plain, friendly, no jargon. See docs/produkt.md.

import { AGENDA_NOTICE } from '../../shared/agenda'

export const strings = {
  app: {
    name: 'referat'
  },

  importRecording: {
    open: 'Importera inspelning',
    choose: 'Välj WAV, MP3 eller MP4',
    change: 'Byt fil',
    checking: 'Kontrollerar ljudspåret…',
    invalid: 'Filen går inte att läsa. Välj en hel inspelning i WAV, MP3 eller MP4.',
    silent: 'Filen saknar ljudspår. Välj en inspelning med ljud.',
    unsupported: 'Ljudformatet stöds inte. Prova att spara ljudet som WAV eller MP3.',
    listen: 'Förhandslyssna på inspelningen',
    title: 'Mötets titel',
    date: 'Mötets datum och tid',
    invalidDate: 'Ange ett giltigt datum och klockslag.',
    project: 'Projekt',
    start: 'Importera och bearbeta',
    preparing: 'Förbereder…',
    local: 'Kopierar ljudet lokalt',
    hint: 'Kontrollera mötestiden som föreslagits från filens ändringsdatum. Referat sparar en kopia av ljudspåret. Originalfilen lämnas orörd.',
    failed:
      'Importen misslyckades. Kontrollera filen, ledigt utrymme och inställningarna och försök igen.',
    imported: 'Importerad'
  },
  notes: {
    title: 'Mina anteckningar',
    private: 'Privata anteckningar',
    mark: 'Bokmärke',
    write: 'Anteckna',
    input: 'Privat anteckning',
    placeholder: 'Skriv en kort anteckning',
    saved: (count: number, time: string): string =>
      'Sparat vid ' + time + ' · ' + count + ' totalt',
    fallback: 'Anteckningen kunde inte sparas. Kontrollera ledigt utrymme.',
    privacy: 'Bara på den här datorn. Välj själv vad du vill infoga när du redigerar protokollet.',
    loadFailed: 'Kunde inte läsa de privata anteckningarna.',
    context: 'Lägg till utdrag',
    change: 'Byt utdrag',
    remove: 'Ta bort utdrag',
    selected: 'Valt utdrag',
    nearby: 'Välj vad du vill spara från samtalet nära markeringen.',
    choose: 'Välj utdrag',
    empty: 'Inget tidsatt tal nära markeringen.',
    stale: 'Transkriptet har ändrats. Välj utdraget på nytt.',
    unavailable: 'Ljudet är inte tillgängligt här.',
    delete: 'Ta bort markering',
    confirmDelete:
      'Ta bort markeringen och eventuellt utdrag? Text som du redan har infogat i protokollet finns kvar där.',
    insert: 'Infoga anteckning',
    insertText: 'Infoga text',
    insertExcerpt: 'Infoga utdrag',
    insertHint:
      'Välj en text att lägga sist i avsnittet. Det du infogar blir en del av protokollet och kan följa med vid delning och i AI-anrop.',
    editError: 'Kunde inte uppdatera anteckningen. Öppna mötet igen.'
  },
  minutes: {
    edit: 'Redigera',
    title: 'Redigera protokoll',
    section: 'Avsnitt',
    text: 'Avsnittets text',
    up: 'Flytta upp',
    down: 'Flytta ned',
    split: 'Dela vid markören',
    splitHint: 'Placera markören mellan de två delar du vill skapa.',
    merge: 'Slå ihop med nästa',
    lock: 'Lås text',
    unlock: 'Lås upp',
    unlockHint: 'Spara upplåsningen innan du ändrar texten.',
    locked: 'Låst',
    undo: 'Ångra',
    comment: 'Privat kommentar',
    privacy: 'Sparas lokalt i historiken. Delas inte vid export eller med AI.',
    history: 'Historik',
    version: 'Tidigare version',
    restore: 'Återställ som utkast',
    restoreHint: 'Du kan granska och ångra ändringarna innan du sparar.',
    restoreLocked: 'Den här versionen ändrar låst text. Lås upp avsnittet och spara först.',
    unsaved: 'Osparade ändringar',
    discard: 'Kasta ändringar',
    keep: 'Fortsätt redigera',
    discardHint: 'Vill du kasta dina osparade ändringar?',
    done: 'Klar',
    openError: 'Kunde inte öppna protokollet för redigering.',
    saveError:
      'Kunde inte spara. Kontrollera om protokollet har ändrats eller om en kommentar är för lång.',
    rewrite: 'Skriv om med AI',
    saveFirst: 'Spara först för att använda AI eller öppna historiken.',
    markHint: 'Markera text för att skriva om en del. Utan markering används hela avsnittet.',
    send: (provider: string): string =>
      'Markeringen, instruktionen och hela transkriptet skickas till ' + provider + '.',
    instruction: 'Instruktion',
    suggest: 'Hämta förslag',
    before: 'Markerad text',
    after: 'Förslag',
    apply: 'Använd förslaget',
    rewriteError:
      'Kunde inte hämta förslaget. Kontrollera AI-inställningarna och att protokollet är aktuellt.',
    preview: 'Förhandsgranska',
    shareNote:
      'Privata kommentarer ingår aldrig. Den sparade listan ersätter avsnittet Actionpunkter när en sådan lista finns.',
    approveCopy: 'Godkänn och kopiera',
    approveSave: 'Godkänn och spara',
    exportError: 'Kunde inte dela protokollet. Förhandsgranska den aktuella versionen igen.'
  },
  evidence: {
    show: 'Granska källor',
    hide: 'Dölj källor',
    check: 'Vissa uppgifter behöver granskas',
    stale: 'Underlaget har ändrats',
    edited: 'Redigerad',
    changed: 'Texten har ändrats. Tidigare hänvisningar visas inte.',
    compare: 'Jämför med dagens transkript. Hänvisningen gäller en tidigare version.',
    note: 'Öppna ett utdrag för att jämföra. AI har tolkat samtalet och kan ha valt fel källa.',
    unknown: 'Okänd talare',
    count: (n: number): string => n + ' utdrag',
    noAudio: 'Ljudfil saknas',
    unavailable: 'Uppspelning inte tillgänglig',
    noSource: 'Källa saknas',
    original: 'Före rättning',
    legacy: 'Inga källhänvisningar sparade',
    approximate: 'Ungefärlig tid'
  },
  common: {
    save: 'Spara',
    saved: 'Sparat',
    cancel: 'Avbryt',
    close: 'Stäng',
    delete: 'Ta bort',
    rename: 'Byt namn',
    back: 'Tillbaka',
    next: 'Nästa',
    skip: 'Hoppa över',
    retry: 'Försök igen',
    showDetails: 'Visa detaljer',
    hideDetails: 'Dölj detaljer',
    optional: 'valfritt',
    install: 'Installera',
    installed: 'Installerad'
  },

  nav: {
    label: 'Huvudmeny',
    home: 'Hem',
    nextRecording: 'Nästa inspelning',
    startsNow: 'börjar nu',
    search: 'Sök i möten',
    calendar: 'Kalender',
    dictations: 'Diktat',
    settings: 'Inställningar'
  },

  calendar: {
    title: 'Kalender',
    options: 'Mötesval',
    seriesOptions: 'Serieval',
    untitled: 'Möte från kalendern',
    editDefaults: (title: string, time: string, series: boolean): string =>
      `${series ? 'Serieval' : 'Mötesval'} för ${title} kl. ${time}`,
    applies: 'Gäller',
    entireSeries: 'Hela serien utom egna undantag',
    only: (when: string): string => `Bara detta tillfälle · ${when}`,
    destination: 'Projekt',
    autoProject: (name?: string): string =>
      name ? `Automatiskt · ${name}` : 'Automatiskt från serien',
    template: 'Protokollmall',
    defaultTemplate: (name?: string): string => (name ? `Standard · ${name}` : 'Standard'),
    missingProject: 'Borttaget projekt',
    missingTemplate: 'Borttagen mall',
    missingFallback:
      'Om projektet saknas hamnar mötet i Utan projekt. Om mallen saknas används standardmallen.',
    fields: 'Från inbjudan',
    titleField: 'Mötesrubrik',
    titleOff: 'Visas och sparas som ”Möte från kalendern”.',
    participants: 'Namn på inbjudna',
    agenda: 'Dagordning',
    agendaNotice: AGENDA_NOTICE,
    agendaInfo: 'Hela inbjudningstexten sparas, även länkar och känsliga uppgifter.',
    useAgenda: 'Använd i första sammanfattningen',
    useAgendaOnce: 'Använd dagordningen den här gången',
    agendaDestination: (to: string): string =>
      `Mottagare · ${to}. Upp till 4 000 tecken delas. Texten kan innehålla känsliga uppgifter.`,
    agendaChanged:
      'AI-tjänsten eller modellen har ändrats. Välj på nytt för att använda dagordningen här.',
    agendaPreview: 'Text som skickas',
    privateFields:
      'Namn och text hämtas först när inspelningen pågår. Outlook kan fråga om lov. Namnlistan stannar på datorn. Namn du bekräftar blir en del av transkriptet. Dagordningen delas bara om du väljer det.',
    reset: 'Återställ',
    inherit: 'Följ serien',
    invitation: 'Från inbjudan',
    invitationNote:
      'Sparat lokalt. Inbjudan visar vilka som bjöds in. Närvaro och talare är inte bekräftade.',
    unavailableField: 'Saknas eller kunde inte läsas i Outlook.',
    truncated: 'Endast en del av den långa inbjudan har sparats.',
    forget: 'Ta bort inbjudningsuppgifter',
    forgetTitle: 'Ta bort inbjudningsuppgifterna?',
    forgetBody:
      'Sparade namn och inbjudningstext tas bort från det här mötet. Bekräftade talarnamn, rubriken, sammanfattningar och originalet i Outlook finns kvar.',
    invitationError: 'Det gick inte att hantera inbjudningsuppgifterna',
    description:
      'Dina möten i Outlook den kommande veckan. Välj vad referat ska spela in. Med kalendertid startar inspelningen automatiskt vid utsatt tid.',
    choice: (title: string, time: string, series: boolean): string =>
      `Inspelning för ${series ? 'serien ' : ''}${title} kl. ${time}`,
    off: 'Spela inte in',
    clock: 'Vid kalendertid',
    call: 'Bekräfta samtal',
    seriesOff: 'Spela inte in serien',
    seriesClock: 'Serie · kalendertid',
    seriesCall: 'Serie · bekräfta samtal',
    manualOnly: 'Starta manuellt',
    zoom: 'Zoom-möte',
    timingHelp:
      '”Bekräfta samtal” väntar på Teams eller Zoom i datorn. Du bekräftar mötet innan inspelningen börjar. Vid osäker träff eller utebliven fråga kan du starta manuellt på Hem.',
    detectionOff:
      'För att bekräfta samtal behöver du slå på ”Fråga när ett möte börjar” i Inställningar. Annars behöver dessa möten startas manuellt.',
    waiting: 'Väntar på samtal',
    confirmHeading: 'Bekräfta kalendermöte',
    confirm: (app: 'teams' | 'zoom', title: string, time: string): string =>
      `Är samtalet i ${app === 'teams' ? 'Teams' : 'Zoom'} ”${title}” kl. ${time}?`,
    confirmBody:
      'Kontrollera att det är rätt möte och berätta för deltagarna att du spelar in. Inspelningen följer samtalet och stoppas när appen slutar använda mikrofonen.',
    confirmRecord: 'Ja, spela in',
    noLongerAvailable:
      'Mötet eller samtalet har ändrats. Kontrollera kalendern eller starta manuellt.',
    refresh: 'Läs in igen',
    todayHeading: 'Dagens möten',
    todayEmpty: 'Inga möten i kalendern idag.',
    todayDone: 'Inga fler möten idag.',
    todayUnavailable: 'Öppna klassiska Outlook för att se dagens möten.',
    stale: 'Kalendern kunde inte uppdateras. Visar senast inlästa möten.',
    earlier: (count: number): string => `Tidigare idag (${count})`,
    more: (count: number): string =>
      count === 1 ? 'Visa ett möte till' : `Visa ${count} möten till`,
    fewer: 'Visa färre',
    ongoing: 'Pågår',
    automatic: 'Spela in automatiskt',
    selected: 'Spelas in automatiskt',
    toggle: (name: string, time: string): string => `Spela in automatiskt – ${name} kl. ${time}`,
    todayHint: 'Ha referat igång när mötet börjar. Valet gäller bara det här tillfället.',
    today: 'idag',
    tomorrow: 'imorgon',
    recordedHeading: 'Valda möten',
    recordedEmpty: 'Inga möten valda än. Välj möten nedan.',
    otherHeading: 'Övriga möten',
    otherEmpty: 'Alla möten den kommande veckan är valda.',
    record: 'Spela in',
    recordSeries: 'Spela in serien',
    stop: 'Sluta',
    skipNext: 'Hoppa över nästa',
    recurring: 'Återkommande',
    single: 'Enskilt möte',
    teams: 'Teams-möte',
    /** "nästa: idag 09:00" for a recurring series. */
    next: (when: string): string => `nästa: ${when}`,
    newProject: 'eget projekt vid första inspelningen',
    skipped: (count: number): string =>
      count === 1 ? '1 tillfälle hoppas över' : `${count} tillfällen hoppas över`,
    undoSkip: 'Ångra',
    allSkipped: 'Alla tillfällen den här veckan hoppas över',
    empty: 'Inga möten i kalendern den kommande veckan.',
    runningHint:
      'referat behöver vara igång när mötet börjar. Slå på ”Ligg kvar i systemfältet” under Inställningar, så räcker det att referat ligger där.',
    unavailableTitle: 'Hittar inte klassiska Outlook',
    unavailableBody:
      'Kalendern läses från den klassiska Outlook-appen för Windows, som behöver vara installerad och inloggad. Nya Outlook och Outlook på webben går inte att läsa härifrån.',
    errorTitle: 'Kalendern gick inte att läsa',
    saveFailed: 'Det gick inte att spara valet'
  },

  dictations: {
    title: 'Diktat',
    description: 'Det du dikterat den senaste veckan. Sparas bara på den här datorn.',
    empty: 'Inga diktat än. Håll dikteringstangenten var som helst i Windows och prata.',
    copy: 'Kopiera',
    copied: 'Kopierat',
    correct: 'Rätta ett ord',
    correctHint:
      'Ett ord som blev fel läggs i ordlistan och skrivs rätt från och med nu, både när du dikterar och i mötestranskript.',
    heard: 'Det som skrevs',
    heardPlaceholder: 'T.ex. kuber nettes',
    shouldBe: 'Ska skrivas',
    shouldBePlaceholder: 'T.ex. Kubernetes',
    addToGlossary: 'Lägg till i ordlistan',
    addedToGlossary: (term: string): string => `${term} finns nu i ordlistan`,
    delete: 'Ta bort diktatet',
    clear: 'Rensa alla',
    cleared: 'Alla diktat är borttagna',
    clearConfirmTitle: 'Ta bort alla diktat?',
    clearConfirmBody:
      'Historiken töms. Texten som redan skrivits in i andra program påverkas inte.',
    clearConfirm: 'Ja, ta bort alla'
  },

  consent: {
    reminder: 'Kom ihåg att berätta för deltagarna att mötet spelas in.',
    copy: 'Kopiera text till chatten',
    copied: 'Text kopierad',
    copyFailed: 'Texten kunde inte kopieras',
    dismiss: 'Dölj påminnelsen'
  },

  home: {
    call: {
      ongoing: {
        teams: 'Ett Teams-möte pågår',
        zoom: 'Ett Zoom-möte pågår',
        browser: 'Ett möte pågår i webbläsaren'
      },
      body: 'Vill du spela in det? Kom ihåg att berätta för deltagarna att mötet spelas in.',
      record: 'Spela in mötet',
      dismiss: 'Inte nu',
      meetingTitle: { teams: 'Teams-möte', zoom: 'Zoom-möte', browser: 'Möte' }
    },
    heroKicker: 'Redo när du är det',
    startRecording: 'Starta inspelning',
    titlePlaceholder: 'Ge mötet en titel (valfritt)',
    summaryTemplate: 'Sammanfattning',
    summaryTemplateHint:
      'Styr vad protokollet blir när mötet är slut. Du kan skapa fler sammanfattningar efteråt.',
    previousMeetings: 'Tidigare möten',
    emptyTitle: 'Ditt första möte väntar',
    emptyBody:
      'När du spelar in ett möte dyker det upp här — med protokoll, beslut och actionpunkter färdiga att dela.',
    emptyCta: 'Starta ditt första möte',
    openMeeting: 'Öppna möte',
    renameMeeting: 'Byt namn',
    deleteMeeting: 'Ta bort möte',
    /** Wraps the meeting's title: "Mötet <titel> och dess ljud …". */
    deleteMeetingBefore: 'Mötet',
    deleteMeetingAfter:
      'och dess ljud, transkript och protokoll tas bort permanent. Det går inte att ångra.',
    moveMeeting: 'Flytta till projekt'
  },

  projects: {
    filterLabel: 'Projekt',
    all: 'Alla möten',
    none: 'Utan projekt',
    newProject: 'Nytt projekt',
    nameLabel: 'Namn',
    namePlaceholder: 'T.ex. Styrgrupp ärendesystem',
    create: 'Skapa projekt',
    created: 'Projektet har skapats',
    settings: 'Projektinställningar',
    defaultTemplate: 'Standardmall',
    defaultTemplateHint:
      'Förvald när du spelar in i projektet. Du kan alltid välja en annan mall för ett enskilt möte.',
    defaultTemplateNone: 'Samma som utanför projekt',
    description: 'Bakgrund till sammanfattningen',
    descriptionHint:
      'Skickas med till modellen för varje möte i projektet. Skriv vad projektet gäller och vilka som brukar vara med och i vilken roll — det hjälper modellen att förstå namn och sammanhang.',
    descriptionPlaceholder:
      'T.ex. Styrgrupp för nytt ärendesystem. Anna Berg är projektledare, Erik är IT-ansvarig.',
    deleteProject: 'Ta bort projekt',
    deleteTitle: 'Ta bort projektet?',
    deleteBody: (name: string, count: number): string =>
      count === 0
        ? `Projektet "${name}" tas bort. Det har inga möten.`
        : `Projektet "${name}" tas bort. ${count === 1 ? 'Dess möte' : `Dess ${count} möten`} finns kvar under Utan projekt.`,
    deleteTermsNote: 'Ordlistetermer som bara gäller projektet tas också bort.',
    deleteConfirm: 'Ja, ta bort projektet',
    deleted: 'Projektet har tagits bort',
    recordingInto: (name: string): string => `Spelas in i ${name}`,
    moveTitle: 'Flytta mötet',
    moveLabel: 'Projekt',
    move: 'Flytta',
    moved: 'Mötet har flyttats',
    emptyProject:
      'Inga möten i projektet ännu. Det du spelar in här hamnar i projektet, och tidigare möten kan du flytta hit från Alla möten.',
    emptyNone: 'Alla möten ligger i ett projekt.',
    overview: 'Projektöversikt',
    overviewIntro:
      'En sammanfattning av alla möten i projektet: läget just nu, beslut hittills, öppna actionpunkter och frågor. Den bygger på varje mötes sammanfattning.',
    overviewFocus: 'Fokus (valfritt)',
    overviewFocusPlaceholder: 'T.ex. bara budgeten',
    overviewFocusHint: 'Lämna tomt för hela projektet.',
    overviewCreate: 'Skapa översikt',
    overviewNew: 'Ny översikt',
    overviewWorking: 'Läser mötena och skriver översikten…',
    overviewMeta: (date: string, n: number): string =>
      `${date} · bygger på ${n === 1 ? '1 möte' : `${n} möten`}`,
    overviewFocusLabel: (focus: string): string => `Fokus: ${focus}`,
    overviewLeftOut: (n: number): string =>
      `${n === 1 ? 'Det äldsta mötet' : `De ${n} äldsta mötena`} fick inte plats och utelämnades.`,
    overviewHistory: 'Översikt',
    overviewCopy: 'Kopiera',
    overviewCopied: 'Kopierat',
    overviewDeleted: 'Översikten har tagits bort',
    overviewFailed: 'Översikten kunde inte skapas'
  },

  status: {
    recording: 'Spelar in',
    recorded: 'Inspelad',
    transcribing: 'Transkriberar',
    diarizing: 'Identifierar talare',
    summarizing: 'Sammanfattar',
    done: 'Klar',
    error: 'Fel'
  },

  recording: {
    title: 'Inspelning pågår',
    untitled: 'Möte utan titel',
    micLabel: 'Mikrofon',
    systemLabel: 'Systemljud',
    pause: 'Pausa',
    resume: 'Återuppta',
    paused: 'Pausad',
    stop: 'Stoppa och spara',
    cancel: 'Avbryt inspelning',
    cancelTitle: 'Avbryt inspelningen?',
    cancelBody:
      'Ljudet och privata anteckningar slängs. Inget protokoll skapas. Det går inte att ångra.',
    cancelConfirm: 'Ja, avbryt',
    cancelKeep: 'Nej, fortsätt spela in',
    systemAudioMissing: 'Systemljud kunde inte fångas — mötet spelas in via mikrofonen.',
    micDeniedTitle: 'Vi kommer inte åt mikrofonen',
    micDeniedBody:
      'referat behöver tillgång till mikrofonen för att spela in. Tillåt mikrofon i Windows sekretessinställningar och försök igen.',
    starting: 'Startar inspelning…',
    liveTitle: 'Live-text',
    liveNote: 'Förhandsvisning — hela transkriptet skapas när du stoppar.',
    liveWaiting: 'Texten dyker upp här efter en stund.',
    liveBehind: 'Transkriberingen hinner inte med, så vissa delar hoppas över.',
    liveUnavailable: 'Live-texten är tillfälligt borta. Inspelningen påverkas inte.',
    liveGap: 'En del hoppades över',
    calendarEndTitle: 'Mötet är slut – stoppa inspelningen?',
    /** When a calendar recording stops by itself, "10:05". */
    calendarEndBody: (time: string): string => `Inspelningen stoppas av sig själv kl. ${time}.`,
    calendarStop: 'Stoppa',
    calendarKeep: 'Fortsätt',
    followingCall: 'Inspelningen följer samtalets mikrofonaktivitet.',
    callContinues: 'Inspelningen fortsätter',
    overtime:
      'Kalendertiden är slut. Inspelningen följer fortfarande samtalet. Du kan ta över och stoppa manuellt.',
    callUncertain:
      'Det gick inte att läsa mikrofonstatus. När kontakten återkommer kan inspelningen stoppas automatiskt.',
    keepManual: 'Ta över manuellt'
  },

  meeting: {
    tabProtocol: 'Protokoll',
    tabTranscript: 'Transkript',
    tabQuestions: 'Fråga',
    questionsList: 'Frågor och svar',
    questionsEmpty:
      'Fråga vad du vill om inspelningen. Jämför svaret med utdrag ur transkriptet när det finns källor.',
    questionsLoadFailed: 'De tidigare frågorna kunde inte läsas',
    questionLabel: 'Din fråga',
    questionPlaceholder: 'T.ex. Vad sa Anna om budgeten?',
    questionAsk: 'Fråga',
    questionThinking: 'Läser transkriptet…',
    questionFailed: 'Frågan kunde inte besvaras',
    questionSaveAsSummary: 'Spara som sammanfattning',
    questionSavedShort: 'Sparad',
    questionSaved: 'Svaret är sparat som sammanfattning',
    questionSaveFailed: 'Svaret kunde inte sparas',
    questionSummaryFailed: 'Sammanfattningen kunde inte startas',
    questionTemplates: 'Ny sammanfattning:',
    questionTemplatesLabel: 'Ny sammanfattning från mall',
    renameHint: 'Klicka för att byta namn',
    summariesAllDeleted:
      'Du har tagit bort alla sammanfattningar av det här mötet. Transkriptet finns kvar — skapa en ny sammanfattning från valfri mall.',
    deleteSummary: 'Ta bort',
    deleteSummaryTitle: 'Ta bort sammanfattningen?',
    deleteSummaryBody: (name: string): string =>
      `Sammanfattningen "${name}" tas bort tillsammans med filen, versionshistoriken och eventuella privata kommentarer. Transkriptet och mötets övriga sammanfattningar påverkas inte. Det går inte att ångra.`,
    openAsEmail: 'Öppna som mejlutkast',
    emailCopied: 'Mejlet är för långt för en länk. Texten är kopierad, klistra in den i utkastet.',
    emailFailed: 'Mejlutkastet kunde inte öppnas',
    actionItemsTitle: 'Actionpunkter',
    actionItemsNone: 'Inga actionpunkter hittades i mötet.',
    actionItemsMissing: 'Actionpunkterna har inte tagits fram för det här mötet än.',
    actionItemsExtract: 'Hämta actionpunkter',
    actionItemsFailed: 'Actionpunkterna kunde inte tas fram',
    actionItemText: 'Actionpunkt',
    actionItemTextPlaceholder: 'Vad ska göras?',
    actionItemOwner: 'Ansvarig',
    actionItemDueLabel: 'Senast',
    actionItemDelete: 'Ta bort punkten',
    actionItemAdd: 'Lägg till punkt',
    actionItemsSaveFailed: 'Ändringen kunde inte sparas',
    actionItemsCopy: 'Kopiera som lista',
    actionItemsCsv: 'Spara som CSV',
    actionItemsCopied: 'Actionpunkterna är kopierade',
    actionItemsSaved: 'Actionpunkterna är sparade',
    actionItemsExportFailed: 'Actionpunkterna kunde inte exporteras',
    audioTitle: 'Inspelningen',
    audioPlay: 'Spela upp',
    audioPause: 'Pausa',
    audioPosition: 'Position i inspelningen',
    playFrom: (time: string): string => `Spela från ${time}`,
    newSummary: 'Ny sammanfattning',
    newSummaryTitle: 'Ny sammanfattning',
    newSummaryIntro: 'Du får en ny version. Tidigare sammanfattningar finns kvar.',
    newSummaryTemplate: 'Mall',
    newSummaryFocus: 'Fokus (valfritt)',
    newSummaryFocusPlaceholder: 'T.ex. bara upphandlingen av nytt ärendesystem',
    newSummaryFocusHint: 'Ange ett ämne eller lämna tomt för hela mötet.',
    newSummaryCreate: 'Skapa sammanfattning',
    summaryGenerating: 'Skapar sammanfattningen…',
    summaryFocusLabel: (focus: string): string => `Fokus: ${focus}`,
    summaryKindLabel: (kind: string): string => `Tolkad som: ${kind}`,
    transcriptEmpty: 'Transkriptet är inte klart än.',
    searchTranscript: 'Sök i transkriptet',
    noMatches: 'Inga träffar',
    copy: 'Kopiera',
    copied: 'Kopierat!',
    saveMarkdown: 'Spara som Markdown',
    saveWord: 'Spara som Word',
    exported: 'Sparad',
    export: 'Exportera',
    pipelineTitle: 'Skapar ditt protokoll',
    pipelineBody: 'Du kan stänga appen — arbetet fortsätter och återupptas nästa gång.',
    errorTitle: 'Något gick fel',
    warningTitle: 'Protokollet är klart — med en notis',
    speakerEditor: (label: string): string => `Namn för ${label}`,
    speakerInviteHint: 'Välj en okänd talare för att se namn från inbjudan.',
    speakerInvitees: 'Inbjudna · Välj ett namn eller skriv ett eget.',
    speakerVoiceMatch: (name: string, invited: boolean): string =>
      invited
        ? `Röstförslaget är ${name}. Namnet finns också i inbjudan.`
        : `Röstförslaget är ${name}.`,
    speakerConfirmation: 'Namnet sparas i transkriptet och kan följa med till AI-tjänsten.',
    speakerVoiceSaved: 'Röstavtrycket sparas lokalt.',
    speakerNoMatch: 'Ingen träff bland inbjudna. Du kan ändå bekräfta ett eget namn.',
    ambiguousSpeakers: 'Flera inbjudna har samma namn. Skriv ett särskiljande namn för dem.',
    confirmSpeaker: 'Bekräfta namn',
    speakerSaveFailed: 'Namnet kunde inte sparas. Kontrollera talaren och försök igen.',
    speakerRenameHint: 'Klicka för att byta namn på talaren',
    speakerNamePlaceholder: 'Namn, t.ex. Anna',
    speakerSuggestionHint: 'Föreslaget namn utifrån rösten — klicka för att bekräfta eller ändra',
    speakerSuggestionDismiss: 'Nej, ta bort förslaget',
    speakersChangedHint:
      'Du har ändrat talarnamn. Skapa protokollet igen så används de nya namnen.',
    updateProtocol: 'Uppdatera protokollet',
    updateSummaries: 'Uppdatera sammanfattningarna',
    addToGlossary: 'Lägg till i ordlistan',
    glossaryTitle: 'Lägg till i ordlistan',
    glossaryIntro:
      'Transkriberingen hör ofta fel på tekniska ord och namn. Lägg till det som hördes och vad det ska vara, så rättas det här och i alla kommande möten.',
    glossaryHeard: 'Hördes som',
    glossaryCorrect: 'Ska vara',
    glossaryCorrectHint: 'Skrivs exakt så här i transkriptet och protokollet.',
    glossaryCorrectPlaceholder: 't.ex. Kubernetes',
    glossaryPickExisting: 'Eller välj en term du redan har',
    glossaryPickNew: 'Ny term',
    glossaryScope: 'Gäller för',
    glossaryScopeProject: (name: string): string => `Bara projektet ${name}`,
    glossaryScopeAll: 'Alla möten',
    glossarySave: 'Spara i ordlistan',
    heardAs: (heard: string): string => `Hördes som: ${heard}`,
    addedWords: 'Tillagt vid rättningen',
    glossaryChangedHint: 'Transkriptet är rättat från ordlistan. Skapa protokollet igen.',
    glossaryNoChange: 'Termen sparades, men den förekommer inte i det här transkriptet.',
    steps: {
      recorded: 'Inspelad',
      transcribing: 'Transkriberar',
      diarizing: 'Identifierar talare',
      summarizing: 'Sammanfattar',
      done: 'Klart'
    }
  },

  onboarding: {
    step: 'Steg',
    of: 'av',
    welcome: {
      title: 'Välkommen till referat',
      body: 'referat spelar in dina möten, skriver ut vad som sagts och skapar ett färdigt protokoll med sammanfattning, beslut och actionpunkter. Du bestämmer själv var AI:n kör — allt kan stanna på din dator.',
      cta: 'Kom igång'
    },
    provider: {
      title: 'Var ska AI:n köra?',
      body: 'Det här avgör vart ditt ljud och din text tar vägen. Du kan ändra det när som helst i inställningarna.',
      local: {
        title: 'På den här datorn',
        body: 'Referat installerar transkriberingen åt dig. Ljudet stannar på datorn.'
      },
      localGuide: 'Så installerar du en lokal AI-server',
      localGpuHint:
        'Har du ett Nvidia-grafikkort kan du lägga till snabbare GPU-transkribering under Inställningar.',
      server: {
        title: 'På företagets server',
        body: 'Din IT-avdelning ger dig en adress och eventuellt en nyckel.'
      },
      cloud: {
        title: 'Molntjänst',
        body: 'Använd OpenAI eller Azure OpenAI. Du anger din API-nyckel.'
      },
      serverAddress: 'Serveradress',
      serverAddressPlaceholder: 'https://ai.företaget.se/v1',
      serverAddressHint: 'Adressen du fått av IT, t.ex. https://ai.företaget.se/v1',
      apiKey: 'API-nyckel',
      apiKeyHint: 'Klistras in en gång och sparas krypterat på din dator.'
    },
    summary: {
      title: 'Vem skriver sammanfattningen?',
      body: 'Har du Codex eller Claude kan de skriva sammanfattningen med din befintliga inloggning. Annars används samma AI som för transkriberingen.',
      same: {
        title: 'Samma som transkriberingen',
        body: 'Det du valde i förra steget.'
      },
      found: 'Hittad på datorn'
    },
    test: {
      title: 'Vi provar anslutningen',
      body: 'Vi kollar att referat når AI:n för både transkribering och sammanfattning.',
      run: 'Testa anslutningen',
      testing: 'Testar…',
      transcription: 'Transkribering',
      summary: 'Sammanfattning',
      allGood: 'Allt fungerar!',
      someFailed: 'En anslutning svarar inte',
      continueAnyway: 'Fortsätt ändå'
    },
    mic: {
      title: 'Testa mikrofonen',
      body: 'Säg något — stapeln nedan ska röra sig. Välj en annan mikrofon om det behövs.',
      device: 'Mikrofon',
      speakNow: 'Säg något så ser du mätaren röra sig',
      looksGood: 'Mikrofonen fungerar'
    },
    dictation: {
      title: 'Vill du också kunna diktera?',
      body: 'Håll en tangent var som helst i Windows, prata och släpp, så skrivs texten där markören står. Det här steget går bra att hoppa över — dikteringen finns under Inställningar.',
      enable: (key: string): string => `Diktera med ${key}`,
      enableHint:
        'Referat ligger kvar i systemfältet så att tangenten fungerar även när fönstret är stängt.',
      installFirst: 'Installera dikteringen ovan först.',
      tryLabel: 'Prova här',
      tryPlaceholder: (key: string): string => `Klicka här, håll ${key} och säg något`,
      tryHint:
        'Första gången laddas språkmodellen ner, så det kan dröja en stund innan texten kommer.'
    },
    finish: 'Klar — sätt igång'
  },

  search: {
    title: 'Sök i möten',
    intro: 'Sök i alla transkript och protokoll. Sökningen sker här på datorn.',
    label: 'Sök efter',
    placeholder: 'Ord eller fras',
    project: 'Projekt',
    allProjects: 'Alla möten',
    noProject: 'Utan projekt',
    time: 'Tid',
    allTime: 'Alla tider',
    last30: 'Senaste 30 dagarna',
    last90: 'Senaste tre månaderna',
    last365: 'Senaste året',
    count: (n: number): string => (n === 1 ? '1 möte' : `${n} möten`),
    none: 'Inga möten innehåller det du sökte.',
    more: (n: number): string => `och ${n} ställen till`,
    inProtocol: (name: string): string => `I ${name.toLowerCase()}`
  },

  settings: {
    title: 'Inställningar',
    tabs: {
      general: 'Allmänt',
      speech: 'Taligenkänning',
      meetings: 'Möten',
      dictation: 'Diktering',
      ai: 'AI-tjänst',
      glossary: 'Ordlista'
    },
    speech: {
      title: 'Taligenkänning',
      description:
        'Svensk taligenkänning som körs på den här datorn. Mötena och dikteringen använder samma, och ljudet lämnar aldrig datorn.',
      cpuTitle: 'Taligenkänning på den här datorn',
      cpuDescription:
        'Referat installerar KB-Whisper, en svensk Whisper-modell, och kör den på processorn. Ingen server eller API-nyckel behövs.',
      cpuSize: 'Cirka 260 MB, plus modellen som laddas ner första gången.',
      gpuTitle: 'Snabbare med Nvidia GPU',
      gpuDescription:
        'Samma taligenkänning på ett Nvidia-grafikkort, flera gånger snabbare. Används automatiskt när den är installerad, och processorn tar över om grafikkortet inte går att använda.',
      gpuSize: 'Cirka 650 MB. Kräver ett Nvidia-grafikkort och en aktuell drivrutin.',
      model: 'Modell',
      modelHint:
        'En större modell hör svenska bättre men tar längre tid. Den laddas ner första gången den används, och byts direkt.',
      modelFailed: 'Modellen kunde inte bytas.',
      models: {
        auto: {
          label: 'Automatiskt (rekommenderas)',
          hint: 'Stor på ett Nvidia-grafikkort, liten på processorn.'
        },
        small: { label: 'Liten', hint: 'Snabbast. Cirka 0,5 GB.' },
        medium: {
          label: 'Medel',
          hint: 'Hör svenska bättre än liten, men tar ungefär tre gånger så lång tid på processorn. Cirka 1,5 GB.'
        },
        large: {
          label: 'Stor',
          hint: 'Hör bäst. På processorn kan en lång diktering ta många sekunder. Cirka 3 GB.'
        }
      }
    },
    audio: {
      title: 'Ljud',
      description: 'Vilken mikrofon som används och om systemljudet spelas in.',
      microphone: 'Mikrofon',
      systemDefault: 'Systemstandard',
      /** A device the browser does not name yet (before mic permission). */
      unnamedMicrophone: (n: number) => `Mikrofon ${n}`,
      systemAudio: 'Spela in systemljud',
      systemAudioHint: 'Fånga det som spelas upp i datorn, t.ex. andra i ett videomöte.',
      consentMessage: 'Text om inspelningen',
      consentMessageHint:
        'När en inspelning startar kan du kopiera texten och klistra in den i mötets chatt. Lämna tomt för att inte visa knappen.'
    },
    background: {
      title: 'I bakgrunden',
      description:
        'Låt referat vara igång när fönstret är stängt, så att det kan märka när ett möte börjar.',
      runInBackground: 'Ligg kvar i systemfältet när fönstret stängs',
      runInBackgroundHint:
        'referat fortsätter i bakgrunden. Öppna det igen eller avsluta det från ikonen i systemfältet.',
      detectCalls: 'Fråga när ett möte börjar',
      detectCallsHint:
        'När Teams, Zoom eller webbläsaren börjar använda mikrofonen frågar referat om mötet ska spelas in. Det märks här på datorn.',
      openAtLogin: 'Starta med Windows',
      openAtLoginHint: 'referat startar dolt i systemfältet när du loggar in.'
    },
    transcription: {
      title: 'Transkribering',
      description: 'Tjänsten som skriver ut vad som sagts under mötet.',
      preset: 'Förval',
      baseUrl: 'Bas-URL',
      model: 'Modell',
      language: 'Språk',
      languageHint: 'Lämna tomt för automatisk igenkänning, eller ange t.ex. sv.',
      builtInReady: 'Mötena skrivs ut med taligenkänningen på den här datorn.',
      builtInMissing: 'Installera taligenkänningen under fliken Taligenkänning först.',
      openSpeech: 'Taligenkänning och modell',
      live: 'Visa text medan du spelar in',
      liveHintLocal:
        'Ljudet skickas i korta bitar till transkriberingen på den här datorn medan mötet pågår. Hela transkriptet skapas som vanligt när du stoppar.',
      liveHintRemote:
        'Ljudet skickas i korta bitar till tjänsten ovan medan mötet pågår, inte bara när du stoppar. Avstängt om du inte slår på det, eftersom ljudet lämnar datorn.'
    },
    summary: {
      title: 'Sammanfattning',
      description: 'Tjänsten som skapar själva protokollet från transkriptet.',
      flavor: 'API-typ',
      flavorOpenAiCompatible: 'OpenAI-kompatibel',
      choice: 'Vem skriver sammanfattningen',
      cards: {
        codex: {
          title: 'Codex',
          body: 'Med din Codex-inloggning. Ingen API-nyckel.'
        },
        claude: {
          title: 'Claude',
          body: 'Med din Claude-inloggning. Ingen API-nyckel.'
        },
        local: {
          title: 'Lokal modell',
          body: 'En modellserver på datorn eller i nätverket, t.ex. Ollama.'
        },
        api: {
          title: 'API-nyckel',
          body: 'OpenAI, Azure OpenAI, Anthropic eller en egen adress.'
        }
      },
      agentNote:
        'Agenten får bara texten den ska bearbeta. Den har inga verktyg, kan inte läsa filer eller söka på webben, och inget sparas i dess historik.',
      service: 'Tjänst',
      agentModel: 'Modell',
      agentModelPlaceholder: 'Agentens standardmodell',
      agentModelHint:
        'Lämna tomt för att låta agenten välja. Testa anslutningen för att se vilka modeller kontot har.',
      status: {
        version: 'Version',
        account: 'Konto'
      },
      updateCodex: 'Uppdatera Codex',
      updatingCodex: 'Uppdaterar Codex…',
      updateCodexManual:
        'Uppdatera Codex med kommandot nedan, eller på samma sätt som det installerades:',
      codexLogin: 'Öppna en terminal och kör codex login, och testa sedan igen.',
      installCodex: 'Så installerar du Codex',
      downloadClaude: 'Ladda ner Claude-programmet',
      downloadingClaude: 'Laddar ner…',
      downloadClaudeHint:
        'Claude körs med ett program som referat laddar ner en gång, i exakt den version referat är byggd för. Det tar cirka 335 MB på disk.',
      downloadClaudeFailed: 'Claude-programmet kunde inte laddas ner',
      claudeLogin: 'Logga in',
      claudeLoginHint:
        'Ett fönster öppnas och webbläsaren visar inloggningen. Logga in där och testa sedan igen här.',
      advanced: 'Avancerat: mallar',
      templatesHint:
        'En mall är instruktionen som styr vad sammanfattningen blir. Du väljer mall när du startar ett möte, och kan skapa fler sammanfattningar av samma möte efteråt.',
      templatePick: 'Mall att ändra',
      templateName: 'Mallens namn',
      promptTemplate: 'Instruktion',
      promptHint:
        '{{transcript}} byts mot transkriptet, {{ordlista}} mot ordlistan, {{fokus}} mot det användaren vill att sammanfattningen ska handla om och {{projekt}} mot projektets bakgrund.',
      templateAdd: 'Ny mall',
      templateNewName: 'Egen mall',
      templateDelete: 'Ta bort mallen',
      templateBuiltIn: 'Inbyggd mall — går att ändra, men inte att ta bort.'
    },
    diarization: {
      title: 'Talare',
      description: 'Märker upp vem som säger vad i transkriptet, som "Talare 1" och "Talare 2".',
      userName: 'Ditt namn',
      userNameHint:
        'Används som ditt talarnamn i transkript och protokoll. Referat vet vilka delar som kom från din mikrofon, så namnet sätts åt dig — utan namn står det "Jag". Fungerar även utan talaridentifiering.',
      userNamePlaceholder: 'T.ex. Anna Svensson',
      enable: 'Identifiera talare',
      enableHint:
        'Kräver en lokal talarserver på din dator eller i nätverket — se guiden på webbplatsen. Namnen går att ändra i efterhand.',
      baseUrl: 'Serveradress',
      baseUrlHint:
        'Adressen till talarservern, t.ex. http://127.0.0.1:8300. Skriv IP-adressen hellre än localhost — servern lyssnar på 127.0.0.1, och localhost kan slå upp till IPv6 i stället.',
      backend: 'Kör talaridentifiering',
      builtIn: 'På den här datorn',
      server: 'Egen server',
      setupTitle: 'Installera lokal talaridentifiering',
      setupDescription:
        'Talarmodellen följer med komponenten, så inget konto och ingen nyckel behövs. Välj CPU eller Nvidia-GPU och installera. Modellen kommer från pyannote och används under CC-BY-4.0.',
      cpuTitle: 'CPU',
      cpuDescription: 'Fungerar utan Nvidia-GPU men kan ta lång tid för ett helt möte.',
      gpuTitle: 'Nvidia GPU',
      gpuDescription: 'Rekommenderas för långa möten. Komponenten kräver flera GB diskutrymme.',
      recognition: {
        enable: 'Känn igen talare mellan möten',
        enableHint:
          'När du namnger en talare sparas ett röstavtryck på din dator, och nästa gång rösten hörs föreslås namnet med ett frågetecken — du bekräftar alltid själv. Har du fyllt i ditt namn ovan sparas även din egen röst automatiskt, eftersom appen vet vilken talare som är du. Röstavtryck räknas som biometriska uppgifter: berätta för mötesdeltagarna och ta bort avtryck på begäran.',
        profilesTitle: 'Sparade röster',
        profilesEmpty:
          'Inga sparade röster än. Namnge en talare i ett transkript så sparas rösten här.',
        profileMeetings: 'möten',
        forget: 'Glöm rösten',
        forgetAll: 'Glöm alla röster',
        forgetAllConfirmTitle: 'Glöm alla röster?',
        forgetAllConfirmBody:
          'Alla sparade röstavtryck tas bort. Namn som redan står i transkript påverkas inte. Det går inte att ångra.',
        forgetAllConfirm: 'Ja, glöm alla'
      }
    },
    dictation: {
      title: 'Diktering',
      description:
        'Håll en tangent var som helst i Windows, prata och släpp. Texten skrivs där markören står. Ljudet stannar på datorn.',
      enable: 'Diktera med en tangent',
      enableHint:
        'Referat ligger kvar i systemfältet medan dikteringen är på, så att tangenten fungerar även när fönstret är stängt.',
      installFirst: 'Installera taligenkänningen under fliken Taligenkänning först.',
      openSpeech: 'Taligenkänning och modell',
      startFailed: 'Dikteringen kunde inte starta.',
      hotkey: 'Tangent',
      hotkeyHint: 'Funktionstangenter och musens tumknappar fungerar bra.',
      hotkeyMode: 'Så startar och stoppar du',
      hotkeyModes: {
        hold: 'Håll in medan jag pratar',
        toggle: 'Tryck för att starta, tryck igen för att stoppa',
        auto: 'Båda: håll in, eller tryck en gång'
      },
      hotkeyModeHint: {
        hold: 'Dikteringen slutar när du släpper knappen.',
        toggle:
          'Du behöver inte hålla in knappen. Dikteringen pågår tills du trycker en gång till.',
        auto: 'Håller du in slutar dikteringen när du släpper. Trycker du kort pågår den tills du trycker igen.'
      },
      hotkeyChange: 'Byt tangent',
      hotkeyWaiting: 'Tryck …',
      hotkeyCatching: 'Tryck den tangent eller musknapp du vill använda. Esc avbryter.',
      hotkeyNeedsModifier:
        'En bokstav, siffra eller mellanslag behöver Ctrl, Alt eller Win med sig, annars går den inte att skriva. Prova igen.',
      hotkeyUnsupported:
        'Den tangenten går inte att använda. Prova en funktionstangent eller en av musens tumknappar.',
      microphone: 'Mikrofon',
      micAutomatic: 'Automatiskt (rekommenderas)',
      micAutomaticHint:
        'Windows standardmikrofon. Är den ett Bluetooth-headset används datorns egen mikrofon i stället.',
      micDefault: 'Windows standardmikrofon.',
      micBluetoothHint:
        'Headsetet byter till samtalsläge medan du dikterar: musiken låter sämre och de första orden kan försvinna.',
      micMissing: 'Hittas inte just nu.',
      micListLater: 'Fler mikrofoner visas här när dikteringen är igång.',
      bluetooth: 'Bluetooth',
      avoidBluetooth: 'Använd inte headsetets mikrofon',
      avoidBluetoothHint:
        'Ett Bluetooth-headset byter till samtalsläge när dess mikrofon används. Under ett samtal i Teams, Zoom eller webbläsaren används headsetet ändå, eftersom det redan är i samtalsläge.',
      language: 'Språk',
      swedish: 'Svenska',
      english: 'Engelska',
      live: 'Skriv in medan jag pratar',
      liveHint:
        'Färdiga fraser skrivs in vid pauserna. Går snabbast med grafikkort; utan skrivs allt in när du släpper tangenten.',
      sounds: 'Ljudsignal när dikteringen startar och slutar',
      rewrite: 'Skriv om med AI innan texten skrivs in',
      rewriteHint:
        'Använder samma AI-tjänst som sammanfattningarna. Det tar några sekunder, och texten skickas dit tjänsten finns. Under tiden kan du välja att infoga texten som den var.',
      rewriteWhen: 'När ska texten skrivas om?',
      rewriteWhenOptions: {
        always: 'Varje gång',
        'with-key': 'Bara när jag håller en knapp',
        'without-key': 'Varje gång, utom när jag håller en knapp'
      },
      rewriteKey: 'Knapp',
      rewriteKeyHint: {
        'with-key':
          'Håll knappen när du börjar diktera, så skrivs texten om. Utan den skrivs texten in direkt. Du kan släppa knappen när dikteringen har startat.',
        'without-key':
          'Håll knappen när du börjar diktera, så skrivs texten in direkt utan omskrivning. Du kan släppa knappen när dikteringen har startat.'
      },
      rewriteKeyInHotkey:
        'Dikteringstangenten innehåller redan den knappen, så den hålls alltid. Välj den andra knappen.',
      rewriteInstruction: 'Vad ska omskrivningen göra?',
      rewriteInstructionHint:
        'T.ex. "Skriv som ett vänligt mejl" eller "Gör texten kort och saklig".'
    },
    glossary: {
      title: 'Ordlista',
      description:
        'Termer som transkriberingen hör fel på. Varje term kan ha flera varianter — samma ord blir olika beroende på vem som talar. En term gäller alla möten, eller bara mötena i ett projekt.',
      empty:
        'Ordlistan är tom. Markera ett felhört ord i ett transkript och välj "Lägg till i ordlistan".',
      canonical: 'Korrekt stavning',
      variants: 'Hördes som',
      variantsHint: 'En variant per rad.',
      variantCount: (n: number): string => (n === 1 ? '1 variant' : `${n} varianter`),
      scope: 'Gäller för',
      scopeAll: 'Alla möten',
      delete: 'Ta bort termen',
      deleteConfirmTitle: 'Ta bort termen?',
      deleteConfirmBody:
        'Termen tas bort ur ordlistan. Transkript som redan rättats behåller rättningen tills protokollet skapas om.',
      deleteConfirm: 'Ja, ta bort'
    },
    appearance: {
      title: 'Utseende',
      description: 'Ljust eller mörkt tema.',
      theme: 'Tema',
      system: 'Följ systemet',
      light: 'Ljust',
      dark: 'Mörkt'
    },
    apiKey: 'API-nyckel',
    apiKeySavedPlaceholder: '••••••• (sparad)',
    apiKeyNewPlaceholder: 'Klistra in nyckel',
    apiKeyHint: 'Sparas krypterat och lämnar aldrig din dator i klartext.',
    testConnection: 'Testa anslutning',
    testing: 'Testar…',
    testOk: 'Anslutningen fungerar',
    rerunOnboarding: 'Kör introduktionen igen',
    version: 'Version',
    presets: {
      'built-in': 'Inbyggd lokal modell',
      local: 'Lokal server',
      openai: 'OpenAI',
      azure: 'Azure OpenAI',
      anthropic: 'Anthropic',
      codex: 'Codex',
      claude: 'Claude',
      custom: 'Egen adress'
    }
  },

  update: {
    ready: 'En ny version är redo — installeras när du stänger appen.',
    restartNow: 'Starta om nu'
  },

  errors: {
    genericTitle: 'Något gick fel',
    loadMeetings: 'Vi kunde inte läsa dina möten just nu.',
    loadMeeting: 'Vi kunde inte öppna mötet.'
  }
} as const
