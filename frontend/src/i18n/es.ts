import type { DurationPart, DurationUnit } from "@/lib/format";

// Every word the app shows, in Spanish (rioplatense). `en.ts` holds the same
// keys in English: the type of this object is the contract between the two.
//
// The app speaks to people who never used crypto. Outside the two groups that
// are meant for the curious and for whoever runs the app (`technical` and
// `setup`), no word of the protocol is shown: `copy.test.ts` fails if one is.

const UNITS: Record<DurationUnit, [one: string, many: string]> = {
  week: ["semana", "semanas"],
  day: ["día", "días"],
  hour: ["hora", "horas"],
  minute: ["minuto", "minutos"],
  second: ["segundo", "segundos"],
};

const duration = (parts: readonly DurationPart[]) =>
  parts.map(({ count, unit }) => `${count} ${UNITS[unit][count === 1 ? 0 : 1]}`).join(" y ");

export const es = {
  /** The BCP 47 tag numbers and dates are written with. */
  locale: "es-AR",

  common: {
    appName: "OneSign",
    close: "Cerrar",
    cancel: "Cancelar",
    retry: "Reintentar",
    continue: "Continuar",
    back: "Volver",
    done: "Listo",
    skip: "Ahora no",
    loading: "Cargando…",
    refresh: "Actualizar",
    copied: "Copiado",
    copy: "Copiar",
    moreDetails: "Más detalles",
    viewInExplorer: "Ver en el explorador",
    lessDetails: "Menos detalles",
    merchant: (shortKey: string) => `Comercio ${shortKey}`,
  },

  format: {
    duration,
    every: (parts: readonly DurationPart[]) => `cada ${duration(parts)}`,
    ago: (parts: readonly DurationPart[]) => `hace ${duration(parts)}`,
    justNow: "recién",
    /** What a plan costs, said the way people say it: "$20 por mes". */
    per: {
      minute: "por minuto",
      day: "por día",
      week: "por semana",
      month: "por mes",
    },
    today: (clock: string) => `hoy ${clock}`,
    yesterday: (clock: string) => `ayer ${clock}`,
    tomorrow: (clock: string) => `mañana ${clock}`,
    inTime: (countdown: string) => `en ${countdown}`,
    now: "ahora",
  },

  money: {
    /** The small tag next to an amount of test dollars. */
    testDollars: "USDM de prueba",
    /** Both kinds of test dollars together, as the wallet's balance. */
    dollars: "dólares de prueba",
    testFaucet: "TEST de prueba",
    unknownToken: "token desconocido",
    ada: "ADA para comisiones",
  },

  nav: {
    label: "Secciones",
    skip: "Saltar al contenido",
    home: "Inicio",
    subscriptions: "Suscripciones",
    activity: "Actividad",
    business: "Mi negocio",
    playground: "Playground",
    /** The button that opens the sidebar where there is no mouse to hover it. */
    menu: "Menú",
  },

  header: {
    language: "Idioma",
    theme: { dark: "Cambiar al modo oscuro", light: "Cambiar al modo claro" },
    connect: "Conectar wallet",
    connectShort: "Conectar",
    network: {
      live: "Red de prueba · En línea",
      connecting: "Red de prueba · Conectando",
      offline: "Red de prueba · Sin conexión",
      unconfigured: "Red de prueba · Sin configurar",
    },
    menu: "Tu cuenta y tu wallet",
  },

  testnet: {
    banner: "Red de prueba: el dinero no es real.",
    faucet: "Conseguir saldo de prueba",
    faucetRunning: "Consiguiendo $100 de prueba",
    faucetDone: "Listo: tenés $100 de prueba en tu wallet",
    faucetNeedsWallet: "Conectá tu wallet para recibir saldo de prueba.",
  },

  wallet: {
    title: "Conectá tu wallet",
    intro:
      "Tu wallet es la app donde guardás tus claves. OneSign te pide que confirmes cada movimiento ahí: nunca ve tus claves.",
    none: "No encontramos ninguna wallet en este navegador.",
    noneHelp:
      "Instalá una de estas, creá tu wallet, elegí la red de prueba (Preprod) y volvé a esta página.",
    lace: "Instalar Lace",
    eternl: "Instalar Eternl",
    rescan: "Buscar de nuevo",
    connecting: (name: string) => `Aprobá la conexión en ${name}…`,
    connected: (name: string) => `Wallet conectada: ${name}`,
    disconnected: "Wallet desconectada",
    wrongNetwork: "Tu wallet está en otra red. Cambiala a Preprod.",
    wrongNetworkHow:
      "Abrí tu wallet, entrá a su configuración, buscá la red y elegí Preprod (la red de prueba). Después volvé a conectarla.",
    copyAddress: "Copiar la dirección de tu wallet",
    copyFailed: "No se pudo copiar. Seleccioná el texto y copialo a mano.",
    disconnect: "Desconectar",
    balance: (amount: string) => `${amount} en tu wallet`,
  },

  testWallet: {
    name: "Wallet de prueba",
    use: "Usar una wallet de prueba en este navegador",
    useHelp: "Sin instalar nada, también en el celular: OneSign crea una wallet de la red de prueba y la guarda en este navegador.",
    another: "O usá una wallet de prueba en este navegador",
    banner: "Wallet de prueba guardada en este navegador. Solo para la red de prueba: nunca la uses con dinero real.",
    privateWindow: "Para probar también como comercio, abrí esta página en una ventana privada: ahí tenés otra wallet de prueba.",
    showWords: "Ver las 24 palabras",
    wordsWarning:
      "Estas 24 palabras abren esta wallet de prueba en cualquier lado. Sirven solo para la red de prueba, y quien las vea puede usarla.",
    wordsReveal: "Mostrarlas",
    wordsHide: "Ocultar las palabras",
    wordsHelp: "Con ellas podés abrir esta misma wallet en Lace o Eternl (elegí Preprod).",
    delete: "Borrar esta wallet de prueba",
    deleteTitle: "¿Borrar esta wallet de prueba?",
    deleteBody:
      "Si tu cuenta OneSign tiene saldo, cerrala antes o guardá las 24 palabras: sin esta wallet no vas a poder firmar por la cuenta.",
    deleteConfirm: "Borrarla",
    keep: "Conservarla",
    deleted: "Wallet de prueba borrada",
    browserData: "Si borrás los datos de este navegador, también se borra la wallet de prueba.",
    signTitle: "Confirmá con tu wallet de prueba",
    signBody: "Tu wallet de prueba firma esto acá mismo, en la página. Deslizá para confirmar, o cancelá.",
    signAction: "Firmar",
    cancel: "Cancelar",
  },

  welcome: {
    title: "Suscripciones que nunca te cobran de más.",
    subtitle: "Cancelás cuando quieras.",
    body: "Cada comercio te cobra solo lo que acordaste, cuando toca. Y tu plata se queda en tu cuenta hasta ese momento.",
    start: "Empezar",
    haveAccount: "Ya tengo una cuenta",
    demo: "Ver una cuenta de ejemplo",
    facts: [
      { title: "Con tope", body: "Nadie te cobra más que el precio del plan." },
      { title: "Cancelás al toque", body: "Un botón y el comercio deja de cobrarte." },
      { title: "Tu plata es tuya", body: "Queda en tu cuenta hasta el día del cobro." },
    ],
  },

  onboarding: {
    title: "Tu cuenta en tres pasos",
    progress: (step: number, of: number) => `Paso ${step} de ${of}`,
    steps: {
      connect: {
        title: "Conectá tu wallet",
        body: "Es donde confirmás cada movimiento. OneSign nunca ve tus claves.",
      },
      create: {
        title: "Creá tu cuenta",
        body: "Tu cuenta guarda tu saldo y tus suscripciones. Crearla cuesta menos de 3 ADA de prueba en comisiones de red.",
        button: "Crear mi cuenta",
        running: "Creando tu cuenta",
        done: "Tu cuenta está lista",
        resume: "Tu cuenta quedó a medio crear. Seguimos desde donde quedó.",
        retrying:
          "Hubo un choque con otra cuenta que se creó al mismo tiempo. Lo intentamos de nuevo: confirmá otra vez en tu wallet.",
      },
      backup: {
        title: "Guardá una copia de tu cuenta",
        body: "Guardá esta copia: sin ella no podés manejar tu cuenta desde otro navegador. No tiene claves ni contraseñas: solo los datos para encontrar tu cuenta.",
        button: "Guardar copia y seguir",
        saved: "Copia guardada",
      },
      fund: {
        title: "Cargá saldo",
        body: "Pasá dólares de prueba de tu wallet a tu cuenta. De ahí te cobran tus suscripciones.",
        amountLabel: "¿Cuánto querés cargar?",
        noDollars: "Tu wallet todavía no tiene dólares de prueba.",
      },
      ada: {
        title: "Para empezar necesitás ADA de prueba (es gratis)",
        body: "Crear tu cuenta usa un poco de ADA de prueba, la moneda de la red de prueba. Tu wallet todavía no tiene: pedila gratis en el faucet oficial de Cardano.",
        steps: [
          "Copiá tu dirección.",
          "Abrí el faucet, elegí Preprod y pegá tu dirección.",
          "Volvé acá: cuando llegue el ADA, seguimos solos.",
        ],
        copy: "Copiar mi dirección",
        open: "Abrir el faucet",
        waiting: "Esperando tu ADA de prueba…",
      },
    },
    confirmations: (count: number) =>
      count === 1
        ? "Vamos a pedirte 1 confirmación en tu wallet."
        : `Vamos a pedirte ${count} confirmaciones en tu wallet.`,
    confirmOf: (step: number, of: number) => `Confirmación ${step} de ${of}`,
    readyIn: "Tu cuenta queda lista en 1 minuto.",
    finish: "Ir a mi cuenta",
    backToPlan: "Volver a la suscripción",
  },

  home: {
    hello: "Hola",
    helloSub: "Esto es lo que pasa con tu plata.",
    demoNote: "Estás viendo la cuenta de ejemplo",
    /** On the sample account: the OneSign collector charges its merchant's plan, never more than once a period. */
    demoAutoCharge: (name: string, per: string) => `${name}: lo cobra el cobrador de OneSign, como mucho una vez ${per}`,
    backToMine: "Volver a mi cuenta",
    startsAtZero: "Tu cuenta empieza en cero. Seguí estos pasos para crearla.",
    walletLabel: (balance: string, count: number) =>
      `Tu cuenta: saldo ${balance}, ${count === 1 ? "1 suscripción" : `${count} suscripciones`}`,
    hiddenBalance: "saldo oculto",
    balanceLabel: "Saldo disponible",
    topUp: "Cargar saldo",
    send: "Enviar",
    hide: "Ocultar el saldo",
    show: "Mostrar el saldo",
    emptyCard: "Sumá tu primera suscripción",
    more: (count: number) => `+${count}`,
    cardLabel: (name: string, price: string) => `${name}, ${price}. Ver detalle`,
    tiles: {
      subscribe: { kicker: "Pegar un link", title: "Suscribirme" },
      activity: { kicker: "Ver", title: "Actividad" },
      business: { kicker: "Cobrar con", title: "Mi negocio" },
    },
    summary: {
      paidThisMonth: "Pagaste este mes",
      nextCharge: "Próximo cobro",
      nextChargeValue: (amount: string, when: string) => `${amount} · ${when}`,
      noneNext: "Ninguno programado",
    },
    chart: {
      title: "¿En qué se va tu plata?",
      empty: "Cuando un comercio te cobre, vas a ver acá cuánto se lleva cada uno.",
      share: (percent: string) => `${percent} del total`,
    },
    noAccount: {
      title: "Creá tu cuenta en 2 minutos",
      body: "Conectá tu wallet, creá tu cuenta y cargá saldo. Después te suscribís con un link.",
      button: "Empezar",
    },
    lowAda: "A tu cuenta le queda poco ADA para comisiones. Cargá saldo y se suma solo.",
    /** "Pagás por mes": what the running subscriptions cost, with their merchants. */
    monthly: {
      title: (per: string) => `Pagás ${per}`,
      open: "Ver mis suscripciones",
      more: (count: number) => `y ${count} más`,
    },
    /** The sheet of the latest movements, on a phone's home. */
    sheet: {
      expand: "Ver toda la actividad",
      collapse: "Volver al inicio",
      filter: "Filtrar movimientos",
      search: "Buscar un comercio",
      searchLabel: "Buscar por comercio",
      searchPlaceholder: "Nombre del comercio",
      kinds: { all: "Todo", in: "Entradas", out: "Salidas" },
      noMatch: "Ningún movimiento coincide.",
    },
  },

  subscriptions: {
    title: "Mis suscripciones",
    add: { kicker: "Agregar", title: "Nueva suscripción" },
    empty: "Todavía no tenés suscripciones.",
    emptyAction: "Pegar link de un comercio",
    nextCharge: "Próximo cobro",
    paidTotal: "Pagado en total",
    /** On the sample account, the merchant whose plan the OneSign collector charges. */
    autoCharge: (per: string) => `Lo cobra el cobrador de OneSign, como mucho una vez ${per}`,
    lastCharge: (ago: string) => `último cobro ${ago}`,
    since: "Desde",
    untilNext: "Hasta el próximo cobro",
    cancel: "Cancelar suscripción",
    chargedThisTime: "Ya te cobró",
    dueNow: "Te puede cobrar ahora",
    startsAt: (when: string) => `Empieza ${when}`,
    activating: "Activándose: tu suscripción queda lista en 1 minuto.",
    activatingAction: "Terminar de activar",
    ended: "Esta suscripción terminó.",
    leftover: (name: string) =>
      `Cancelaste ${name}. Queda un paso opcional para borrarlo del todo de tu cuenta.`,
    leftoverAction: "Borrarlo del todo",
    leftoverRunning: (name: string) => `Borrando a ${name} de tu cuenta`,
    leftoverDone: (name: string) => `${name} ya no figura en tu cuenta`,
    notYours: "Esta cuenta es de otra wallet: conectá la tuya para manejarla.",
  },

  cancel: {
    title: (name: string) => `¿Cancelar ${name}?`,
    body: (name: string) => `Vas a cancelar tu suscripción a ${name}. No te va a cobrar más.`,
    note: "Lo que ya pagaste no vuelve, y tu saldo queda en tu cuenta.",
    confirm: "Sí, cancelar",
    keep: "No, mantener",
    running: (name: string) => `Cancelando ${name}`,
    done: (name: string) => `Listo: ${name} ya no te puede cobrar`,
  },

  subscribe: {
    pageTitle: "Suscribirte",
    invalidTitle: "Este link de plan no es válido",
    invalidBody:
      "Puede que esté cortado o que lo hayan cambiado. Pedile al comercio que te lo mande de nuevo.",
    never: "Nunca te va a cobrar más que esto.",
    anytime: "Cancelás cuando quieras, desde la app.",
    firstCharge: (when: string) => `Primer cobro: ${when}.`,
    button: "Suscribirme",
    working: (name: string) => `Suscribiéndote a ${name}`,
    success: (name: string) => `¡Listo! Te suscribiste a ${name}`,
    successBody: (price: string) =>
      `Te va a cobrar ${price} y nunca más que eso. Lo ves y lo cancelás desde Suscripciones.`,
    notify: "Avisale al comercio",
    notifyBody:
      "Mandale este link para que vea tu suscripción y pueda cobrarte. No tiene claves: solo los datos para encontrar tu cuenta.",
    copyLink: "Copiar link",
    goToSubscriptions: "Ver mis suscripciones",
    already: "Ya estás suscripto a este plan.",
    otherTerms:
      "Ya tenés otra suscripción con este comercio, con otro precio. Cancelala primero para pasarte a este plan.",
    ownPlan: "Este plan es tuyo: compartí el link con tus clientes.",
    needFunds: (amount: string) => `Para el primer cobro necesitás ${amount} en tu cuenta.`,
    fundFirst: "Cargar saldo",
    noAccountYet: "Primero creamos tu cuenta, y después volvemos acá.",
    tooShort: (minimum: string) =>
      `Tu cuenta acepta cobros cada ${minimum} como mínimo, y este plan cobra más seguido.`,
    activating: "Activándose: tu suscripción queda lista en un minuto.",
    activatingContinue: "Seguir",
  },

  paste: {
    title: "Pegá el link de un comercio",
    label: "Link del plan",
    placeholder: "https://…/subscribe?plan=…",
    open: "Ver el plan",
    invalid: "Eso no es un link de plan de OneSign.",
  },

  topUp: {
    title: "Cargar saldo",
    amount: "¿Cuánto querés cargar?",
    inWallet: (amount: string) => `Tenés ${amount} en tu wallet.`,
    tooMuch: "Es más de lo que tenés en tu wallet.",
    notAnAmount: "Escribí un monto, por ejemplo 20.",
    noDollars: "Tu wallet no tiene dólares de prueba todavía.",
    which: "¿Qué dólares de prueba?",
    feesNote: "Se suma un poco de ADA para las comisiones de tus suscripciones.",
    confirm: (amount: string) => `Vas a pasar ${amount} de tu wallet a tu cuenta.`,
    submit: (amount: string) => `Cargar ${amount}`,
    submitEmpty: "Cargar saldo",
    running: (amount: string) => `Cargando ${amount}`,
    done: (amount: string) => `Listo: cargaste ${amount}`,
    more: "Más opciones",
    adaLabel: "ADA para comisiones (opcional)",
    adaHint: "Si lo dejás vacío, sumamos lo que tu cuenta necesita.",
  },

  send: {
    title: "Enviar",
    recipient: "¿A quién? (dirección de su wallet)",
    amount: "¿Cuánto?",
    available: (amount: string) => `Tenés ${amount} en tu cuenta.`,
    tooMuch: "Es más de lo que tenés en tu cuenta.",
    notAnAmount: "Escribí un monto, por ejemplo 12,5.",
    notAnAddress: "Eso no parece una dirección de wallet de Cardano.",
    notTestnet: "Esa dirección no es de la red de prueba: tiene que empezar con addr_test1.",
    isAccount: "Esa es una cuenta OneSign. Para cargarle saldo, el dueño usa Cargar saldo.",
    isContract:
      "Esa dirección no es de una wallet: lo que mandes ahí se pierde. Pedile a la persona la dirección de su wallet.",
    confirm: (amount: string, to: string) => `Vas a enviar ${amount} a ${to}.`,
    submit: (amount: string) => `Enviar ${amount}`,
    submitEmpty: "Enviar",
    running: (amount: string) => `Enviando ${amount}`,
    done: (amount: string) => `Listo: enviaste ${amount}`,
    more: "Más opciones",
    adaLabel: "ADA (opcional)",
    adaAvailable: (amount: string) => `Tu cuenta tiene ${amount}.`,
    recents: "Recientes",
    recentLabel: (address: string) => `Enviar a ${address}`,
    to: (address: string) => `Para ${address}`,
    change: "Cambiar",
    keypad: "Teclado",
    erase: "Borrar",
  },

  activity: {
    title: "Actividad",
    empty: "Todavía no hay movimientos en tu cuenta.",
    emptyAction: "Cargar saldo",
    noAccount:
      "Acá vas a ver cada movimiento de tu cuenta: lo que cargás, lo que te cobran y lo que enviás. Empezá creando tu cuenta.",
    latest: (count: number) => `Tus últimos ${count} movimientos.`,
    error: "No pudimos leer tus movimientos.",
    kinds: {
      created: "Creaste tu cuenta",
      deposit: "Cargaste saldo",
      charge: (name: string) => `${name} te cobró`,
      payment: "Enviaste",
      paymentTo: (address: string) => `Enviaste a ${address}`,
      subscribed: (name: string) => `Te suscribiste a ${name}`,
      cancelled: (name: string) => `Cancelaste ${name}`,
      other: "Movimiento de tu cuenta",
    },
    openTx: "Ver en el explorador",
    detail: "Detalle",
    /** The dot on a movement's badge: how it stands. */
    status: { done: "Confirmado", pending: "Confirmando", failed: "No se hizo" },
  },

  /** "Deslizá para confirmar": the step before the wallet is asked to sign. */
  confirm: {
    slide: "Deslizá para confirmar",
    slideLabel: (action: string) => `${action}: deslizá para confirmar`,
    button: "Confirmar",
  },

  /** The screen that says it is done, once the movement is confirmed. */
  success: {
    sent: (amount: string) => `${amount} enviados`,
    sentTo: (to: string) => `A ${to}`,
    loaded: (amount: string) => `${amount} cargados`,
    loadedBody: "Ya está en tu cuenta.",
    subscribed: (name: string) => `Te suscribiste a ${name}`,
    cancelled: "Suscripción cancelada",
    cancelledBody: (name: string) => `${name} ya no te puede cobrar.`,
    close: "Tocá para cerrar",
  },

  business: {
    title: "Mi negocio",
    subtitle: "Creá un plan, compartí el link y cobrá.",
    connect: "Conectá tu wallet para crear planes y cobrar.",
    plans: {
      title: "Mis planes",
      add: { kicker: "Crear", title: "Nuevo plan" },
      empty: "Todavía no creaste planes.",
      name: "Nombre del plan",
      namePlaceholder: "Por ejemplo: Café del mes",
      price: "Precio en dólares",
      frequency: "¿Cada cuánto cobrás?",
      frequencies: {
        minute: "Cada minuto (demo)",
        fiveMinutes: "Cada 5 minutos (demo)",
        day: "Cada día",
        week: "Cada semana",
        month: "Cada mes",
      },
      money: "Cobrás en",
      create: "Crear plan",
      created: "Plan creado. Compartí el link con tus clientes.",
      nameMissing: "Ponele un nombre.",
      nameTooLong: "Usá 40 letras como máximo.",
      priceProblem: "Escribí un precio mayor que 0, por ejemplo 20.",
      share: "Link para compartir",
      shareBody: "Quien abra este link ve tu plan y se suscribe con un botón.",
      copyLink: "Copiar link",
      qr: (name: string) => `Código QR del link de ${name}`,
      remove: "Borrar este plan",
      removeConfirm: (name: string) =>
        `¿Borrar ${name}? El link deja de mostrarse acá, pero quien ya se suscribió sigue suscripto.`,
      demo: "Plan de ejemplo",
    },
    customers: {
      title: "Mis clientes",
      empty: "Cuando alguien se suscriba, pedile el link que le da la app y pegalo acá.",
      name: (id: string) => `Cliente ${id}`,
      add: "Agregar cliente",
      addTitle: "Agregar un cliente",
      addLabel: "Link o datos de la cuenta del cliente",
      addPlaceholder: "https://…/business?customer=…",
      addHelp: "La app le da este link a tu cliente apenas se suscribe.",
      added: "Cliente agregado",
      invalid: "Eso no es un link de cliente de OneSign.",
      conflict:
        "Ya tenés guardada una cuenta con esta dirección y otros datos. No se reemplazó: pedile el link de nuevo a tu cliente.",
      notInPlan: "Este cliente no está en ninguno de tus planes.",
      noSubscription: "Esta cuenta no tiene una suscripción tuya.",
      charge: (amount: string) => `Cobrar ahora · ${amount}`,
      charging: (amount: string) => `Cobrando ${amount}`,
      charged: (amount: string) => `Cobraste ${amount}`,
      totalCharged: "Cobrado en total",
      plan: "Plan",
      status: {
        ready: "Listo para cobrar",
        charged: (when: string) => `Ya cobraste. Próximo: ${when}`,
        waiting: (when: string) => `Podés cobrar ${when}`,
        activating: "Activándose",
        cancelled: "Canceló la suscripción",
        ended: "La suscripción terminó",
        noFunds: "No tiene saldo suficiente",
      },
      reasons: {
        connect: "Conectá tu wallet para cobrar.",
        waiting: (when: string) => `Todavía no: podés cobrar ${when}.`,
        activating: "Su suscripción se está activando: esperá un minuto.",
        noFunds: (held: string) => `Le quedan ${held}: no alcanza para este cobro.`,
        noAda: "A su cuenta le falta ADA para comisiones: tiene que cargar saldo.",
        busy: "Hay otro movimiento en curso. Esperá a que termine.",
        ownAccount: "Es tu propia cuenta: no podés cobrarte a vos.",
      },
      remove: "Quitar este cliente",
      removeConfirm: "¿Quitar este cliente de la lista? Su suscripción sigue igual.",
    },
  },

  account: {
    title: "Tu cuenta",
    backup: "Guardar copia de mi cuenta",
    backupHint:
      "Guardá esta copia: sin ella no podés manejar tu cuenta desde otro navegador.",
    backupDone: "Copia guardada en tus descargas",
    import: "Importar una copia",
    importTitle: "Importar tu cuenta",
    importLabel: "Archivo de copia, o su contenido",
    importFile: "Elegir archivo",
    importPlaceholder: '{ "owner": "…", … }',
    importSubmit: "Importar",
    importDone: "Cuenta importada",
    replaceConfirm: "Ya tenés esta cuenta en este navegador. ¿Reemplazarla con la copia?",
    remove: "Quitar esta cuenta de este navegador",
    removeConfirm:
      "¿Quitar esta cuenta de este navegador? Tu saldo y tus suscripciones siguen igual, pero vas a necesitar la copia para volver a verla acá.",
    useDemo: "Ver la cuenta de ejemplo",
    switch: "Cambiar de cuenta",
    addressWarning: "No mandes fondos directo a esta dirección: se pierden. Para sumar saldo usá Cargar saldo.",
    notFoundTitle: "No encontramos esta cuenta",
    notFoundBody:
      "Puede que se haya cerrado o que sea de otra red. Probá con otra copia.",
    errorTitle: "No pudimos leer tu cuenta",
    stale: "No pudimos actualizar. Mostramos lo último que leímos.",
    updated: (ago: string) => `Actualizado ${ago}`,
    close: {
      button: "Cerrar mi cuenta",
      title: "Cerrar tu cuenta",
      body: "Te devolvemos todo tu saldo y el ADA de la cuenta a tu wallet. Hacen falta dos confirmaciones.",
      blocked: "Antes de cerrar la cuenta, cancelá tus suscripciones y esperá a que terminen de borrarse.",
      submit: "Cerrar mi cuenta",
      running: "Cerrando tu cuenta",
      done: "Cuenta cerrada: tu saldo volvió a tu wallet",
    },
  },

  accountForm: {
    problems: {
      notJson: "Eso no es una copia de cuenta. Pegá el archivo entero, de la primera llave a la última.",
      notAnAccount: "Eso no es una copia de una cuenta OneSign.",
      wrongNetwork: "Esa copia es de otra red. Esta app usa la red de prueba.",
      addressMismatch: "Los datos de esa copia no coinciden entre sí: puede estar modificada.",
      invalidParameters: "Los datos de esa copia no son válidos.",
      blueprintMissing: "Esta versión de la app está incompleta. Recargá la página.",
    },
  },

  stepper: {
    done: "Hecho",
    active: "En curso",
    pending: "Pendiente",
    failed: "Falló",
  },

  toasts: {
    region: "Avisos",
    dismiss: "Cerrar el aviso",
    technical: "Detalles técnicos",
  },

  tx: {
    phase: {
      preparing: "Preparando…",
      waitingChain: "Esperando a la red…",
      signing: "Confirmá en tu wallet…",
      submitting: "Enviando…",
      confirming: "Confirmando… (unos 20 s)",
    },
    gate: {
      noProvider: "La app no está conectada a la red.",
      connect: "Conectá tu wallet para confirmar.",
      wrongNetwork: "Cambiá tu wallet a Preprod.",
      noKey: "Esa wallet no puede confirmar movimientos. Probá con otra.",
      notOwner: "Esta cuenta es de otra wallet. Conectá la tuya.",
      busy: "Hay otro movimiento en curso. Esperá a que termine.",
    },
  },

  /** What happened and what to do, for each thing that can go wrong. */
  errors: {
    BLUEPRINT_MISSING: "Esta versión de la app está incompleta. Recargá la página.",
    ACCOUNT_NOT_FOUND: "No encontramos esa cuenta en la red de prueba.",
    UNEXPECTED_DATUM: "Esa cuenta no tiene la forma de una cuenta OneSign, así que no la tocamos.",
    CREDENTIAL_ALREADY_REGISTERED:
      "Hubo un choque con otra cuenta creada al mismo tiempo. Probá de nuevo.",
    NO_SEED_UTXO: "Tu wallet no tiene ADA de prueba para crear la cuenta. Conseguí ADA de prueba y volvé.",
    INVALID_PERMISSION: "Ese plan no es válido.",
    INSUFFICIENT_WALLET_ADA: (missing: string | null) =>
      missing === null
        ? "A tu cuenta le falta ADA para comisiones. Cargá saldo y probá de nuevo."
        : `A tu cuenta le faltan ${missing} ADA para comisiones. Cargá saldo y probá de nuevo.`,
    INSUFFICIENT_WALLET_FUNDS: "No tenés saldo suficiente en tu cuenta.",
    NO_PERMISSION: "Esa wallet no tiene una suscripción en esta cuenta.",
    PERMISSION_NOT_STARTED: (countdown: string | null) =>
      countdown === null
        ? "La suscripción todavía no empezó."
        : `La suscripción todavía no empezó: empieza en ${countdown}.`,
    PERMISSION_ENDED: "La suscripción terminó: ya no se puede cobrar.",
    PERIOD_ALREADY_CHARGED: (countdown: string | null) =>
      countdown === null
        ? "Ya cobraste esta vez, y era la última."
        : `Ya cobraste esta vez. El próximo cobro es en ${countdown}.`,
    PERIOD_ENDING: (countdown: string | null) =>
      countdown === null
        ? "Ya no queda tiempo para este cobro."
        : `Ya no queda tiempo para este cobro. El próximo es en ${countdown}.`,
    NOT_A_MEMBER: "La suscripción se está activando: esperá un minuto.",
    MEMBERS_UNCHANGED: "No hay nada que cambiar.",
    NO_PENDING_CHANGE: "No hay nada pendiente.",
    TOO_EARLY_TO_APPLY: (countdown: string | null) =>
      countdown === null ? "Todavía no: esperá un poco." : `Todavía no: falta ${countdown}.`,
    EXCESSIVE_FEE:
      "La comisión de red salió más alta de lo normal, así que no te pedimos confirmar. Probá en un rato.",
    INVALID_ARGUMENT: "Alguno de los datos no es válido.",
    TERMS_MISMATCH:
      "Esta suscripción no coincide con tu plan (otro precio, otra frecuencia o otro destino). No la cobramos.",
    RECIPIENT_IS_SCRIPT:
      "Esa dirección no es de una wallet: lo que mandes ahí se pierde. Pedile a la persona la dirección de su wallet.",
    providerUnreachable: "No llegamos a la red de prueba. Revisá tu conexión y probá de nuevo.",
    providerRejectedKey:
      "La red de prueba rechazó la clave de acceso de la app. Quien la instaló tiene que revisarla.",
    providerRateLimited: "La red de prueba está recibiendo muchos pedidos. Esperá unos segundos.",
    providerFailed: (status: number) => `La red de prueba respondió con un error (${status}). Probá de nuevo.`,
    providerBehind: "La red todavía no muestra tu último movimiento. Esperá unos segundos y probá de nuevo.",
    walletDeclined: "Rechazaste el pedido en tu wallet.",
    walletFailed: "Tu wallet no respondió. Abrila y probá de nuevo.",
    signDeclined: "Cancelaste la confirmación",
    missingSignatures: "La wallet conectada no es la que tiene que confirmar esto.",
    rejected: "La red rechazó el movimiento. No se hizo ningún cambio.",
    rejectedBy: (who: string) => `${who} rechazó el movimiento. No se hizo ningún cambio.`,
    rejectedByScript: "Una regla de la cuenta rechazó el movimiento. No se hizo ningún cambio.",
    rejectedByRule: (rule: string) => `La red rechazó el movimiento (${rule}). No se hizo ningún cambio.`,
    refusers: {
      pullPermissions: "La regla de cobros",
      ownerDeposit: "La regla de depósitos",
      smartWallet: "Tu cuenta",
      settings: "La configuración de tu cuenta",
      ledger: "La red",
    },
    ledger: {
      outsideValidity: "El movimiento llegó tarde y venció. No se hizo ningún cambio: probá de nuevo.",
      badInputs:
        "Tu cuenta cambió mientras confirmabas (otro movimiento entró primero). Revisá y probá de nuevo.",
    },
    submitFailed: "No pudimos enviar el movimiento. Probá de nuevo: no se paga dos veces.",
    txExpired: "El movimiento venció antes de confirmarse. No se hizo ningún cambio: probá de nuevo.",
    txNotConfirmed:
      "Pasaron 5 minutos y el movimiento no aparece todavía. Puede entrar igual: miralo en el explorador antes de repetirlo.",
    walletEmpty: "Tu wallet no tiene fondos en la red de prueba. Revisá que esté en Preprod y conseguí ADA de prueba.",
    walletShort: (missing: string | null) =>
      missing === null
        ? "A tu wallet no le alcanza para esto."
        : `A tu wallet le faltan ${missing} para esto.`,
    noCollateral:
      "Tu wallet necesita unos 5 ADA de prueba libres como garantía de red. Conseguí ADA de prueba y probá de nuevo. En Lace se activa en su configuración, en la opción que aparta esos 5 ADA.",
    wouldBeRefused: "Este movimiento no se puede hacer, así que no te pedimos confirmarlo.",
    wouldBeRefusedBy: (who: string) => `${who} no permite este movimiento, así que no te pedimos confirmarlo.`,
    stateChanged: "Tu cuenta o tu wallet cambiaron recién. Probá de nuevo.",
    buildFailed: "No pudimos preparar el movimiento. Probá de nuevo.",
    aborted: "Se interrumpió.",
    unknown: "Algo falló. Probá de nuevo.",
  },

  /** What each error lets the person do about it, as a button. */
  errorActions: {
    topUp: "Cargar saldo",
    faucet: "Conseguir saldo de prueba",
    retry: "Reintentar",
    connect: "Conectar wallet",
  },

  /**
   * What is folded under "Detalles técnicos": the words of the protocol, for
   * whoever wants them. The only group, with `setup`, where they are allowed.
   */
  technical: {
    summary: "Detalles técnicos",
    merchantKey: "Clave del comercio (puller)",
    payee: "Dirección de cobro (payee)",
    asset: "Token (policy y nombre)",
    amount: "Monto por período, en unidades base",
    period: "Período",
    start: "Inicio del período 0",
    end: "Fin",
    noEnd: "Sin fin",
    member: "Miembro de la cuenta",
    memberYes: "Sí",
    memberNo: "No (pendiente de apply)",
    account: "Smart Wallet (dirección de la cuenta)",
    settings: "Settings",
    owner: "Owner (key hash)",
    lastTx: "Última transacción (hash)",
    tx: "Transacción (hash)",
    errorCode: "Código",
    copy: (what: string) => `Copiar: ${what.toLowerCase()}`,
    open: (what: string) => `Ver en el explorador: ${what.toLowerCase()}`,
    explorer: "Ver en el explorador",
    pendingMembers: "Cambio de miembros pendiente",
  },

  /** What whoever runs the app has to set up: shown to a developer. */
  setup: {
    providerTitle: "Falta configurar cómo leer la cadena",
    missingKey:
      "No hay clave del proveedor. Copiá frontend/.env.example a frontend/.env.local, completá VITE_PROVIDER_API_KEY con una clave de preprod y volvé a correr just frontend.",
    unknownProvider: (value: string) =>
      `VITE_PROVIDER dice "${value}". Los proveedores que conozco son demeter y blockfrost.`,
    wrongNetwork:
      'La clave de Blockfrost no es de preprod: un project id de preprod empieza con "preprod".',
    blueprintTitle: "Esta versión no trae los validadores",
    blueprintBody:
      "Sin el blueprint on-chain no puedo derivar las direcciones de una cuenta. Corré just build en la raíz del repositorio y recargá la página.",
  },
};

export type Messages = typeof es;
