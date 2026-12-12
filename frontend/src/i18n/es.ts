import type { DurationPart, DurationUnit } from "@/lib/format";

// Every word the app shows, in Spanish (rioplatense). `en.ts` holds the same
// keys in English: the type of this object is the contract between the two.

const UNITS: Record<DurationUnit, [one: string, many: string]> = {
  week: ["semana", "semanas"],
  day: ["día", "días"],
  hour: ["h", "h"],
  minute: ["min", "min"],
  second: ["s", "s"],
};

const duration = (parts: readonly DurationPart[]) =>
  parts.map(({ count, unit }) => `${count} ${UNITS[unit][count === 1 ? 0 : 1]}`).join(" ");

export const es = {
  /** The BCP 47 tag numbers and dates are written with. */
  locale: "es-AR",

  common: {
    appName: "OneSign",
    close: "Cerrar",
    cancel: "Cancelar",
    retry: "Reintentar",
    continue: "Continuar",
    loading: "Cargando…",
    refresh: "Actualizar",
    merchant: (shortKey: string) => `Comercio ${shortKey}`,
    period: (number: number) => `Período ${number}`,
    viewInExplorer: "Ver en el explorador",
    copied: "Copiado",
  },

  format: {
    duration,
    every: (parts: readonly DurationPart[]) => `cada ${duration(parts)}`,
    ago: (parts: readonly DurationPart[]) => `hace ${duration(parts)}`,
    justNow: "recién",
  },

  nav: {
    label: "Secciones",
    wallet: "Mi wallet",
    merchant: "Comercio",
    security: "Seguridad",
    playground: "Playground",
  },

  /** What each view is for, in a line under its title. */
  views: {
    wallet: "Tu saldo, quién puede cobrarte y cuánto cobró.",
    merchant: "Tu permiso en la cuenta de un cliente, y el cobro de cada período.",
    security: "Qué puede intentar un comercio o un extraño, y quién lo frena.",
    playground: "Cada componente en cada estado, con datos de muestra.",
  },

  header: {
    language: "Idioma",
    theme: { dark: "Cambiar al modo oscuro", light: "Cambiar al modo claro" },
    connect: "Conectar wallet",
    network: {
      live: "Preprod · En vivo",
      connecting: "Preprod · Conectando",
      offline: "Preprod · Sin conexión",
      unconfigured: "Preprod · Sin proveedor",
    },
    block: (height: string) => `Último bloque: ${height}`,
  },

  wallet: {
    title: "Conectar wallet",
    intro:
      "Elegí una wallet instalada en este navegador. OneSign lee tu dirección y tu saldo, y te pide una firma por cada transacción: tus claves no salen de la wallet.",
    none: "No encontré wallets en este navegador. Instalá Lace, Eternl o Nami, pasala a preprod y buscá de nuevo.",
    rescan: "Buscar de nuevo",
    connecting: (name: string) => `Aprobá la conexión en ${name}…`,
    connected: (name: string) => `Wallet conectada: ${name}`,
    disconnected: "Wallet desconectada",
    wrongNetwork: "Esa wallet está en mainnet. Cambiala a Preprod y conectala de nuevo.",
    menu: "Wallet conectada",
    copyAddress: "Copiar dirección",
    copyFailed: "No se pudo copiar. Seleccioná el texto y copialo a mano.",
    disconnect: "Desconectar",
    balance: "Saldo",
    tusdm: "tUSDM de prueba",
  },

  setup: {
    providerTitle: "Falta configurar cómo leer la cadena",
    missingKey:
      "Copiá frontend/.env.example a frontend/.env, completá VITE_PROVIDER_API_KEY con una clave de preprod y volvé a correr just frontend.",
    unknownProvider: (value: string) =>
      `VITE_PROVIDER dice "${value}". Los proveedores que conozco son demeter y blockfrost.`,
    wrongNetwork:
      "La clave de Blockfrost no es de preprod: un project id de preprod empieza con \"preprod\".",
    blueprintTitle: "Esta versión no trae los validadores",
    blueprintBody:
      "Sin el blueprint on-chain no puedo derivar las direcciones de una cuenta. Corré just build en la raíz del repositorio y recargá la página.",
  },

  noAccount: {
    title: "Todavía no tenés una cuenta OneSign",
    pitch:
      "OneSign es débito automático para Cardano: le das a un comercio permiso para cobrarte hasta un monto por período, y lo revocás con una firma.",
    create: "Crear cuenta",
    haveOne: "¿Ya tenés una cuenta?",
    saved: "Cuentas que ya cargaste en este navegador",
    paste: "Pegar los datos de la cuenta",
    demo: "Ver la cuenta de demo",
    facts: [
      {
        title: "Cobro con tope",
        body: "El comercio cobra solo, hasta un monto por período. Ni una unidad más.",
      },
      {
        title: "Revocás con una firma",
        body: "El permiso deja de valer apenas la revocación entra en un bloque.",
      },
      {
        title: "La plata se queda con vos",
        body: "Sigue en tu Smart Wallet hasta el día del cobro, y sirve para cualquier otro pago.",
      },
    ],
  },

  accountForm: {
    label: "Datos de la cuenta",
    placeholder: '{ "owner": "…", "settingsSeed": { … }, "walletSeed": { … }, … }',
    help: "Los parámetros de la cuenta en JSON, o el contenido entero de deployments/preprod.json. Son datos públicos de la cadena: no llevan ninguna clave.",
    submit: "Leer cuenta",
    saved: "Cuenta cargada",
    problems: {
      notJson: "Eso no es JSON. Pegá el archivo entero, de la primera llave a la última.",
      notAnAccount:
        "No encuentro los parámetros de una cuenta: owner, settingsSeed, walletSeed, applyDelayMs, minPeriodMs y maxPermissions.",
      wrongNetwork: "Ese registro es de otra red. Esta app lee preprod.",
      addressMismatch:
        "La dirección o los hashes de scripts del registro no coinciden con los derivados de sus parámetros y los validadores de esta versión.",
      invalidParameters: "Los parámetros de la cuenta no son válidos.",
      blueprintMissing:
        "Esta versión no trae los validadores, así que no puedo derivar la cuenta. Corré just build y recargá.",
    },
  },

  createAccount: {
    title: "Crear tu cuenta OneSign",
    intro:
      "Son dos transacciones que firmás vos, una después de la otra. Ninguna le da permisos a nadie.",
    steps: {
      settings: {
        title: "Crear la configuración",
        body: "Lanza el Settings de tu cuenta: la lista de quiénes pueden firmar un gasto, que arranca solo con vos.",
      },
      wallet: {
        title: "Crear el Smart Wallet",
        body: "Crea tu wallet con sus dos reglas: pull_permissions decide quién cobra, cuánto y cuándo; owner_deposit hace que solo vos puedas depositar.",
      },
    },
    after: "Después depositás tUSDM y ADA, y ya podés suscribirte a un plan.",
    submit: "Crear cuenta",
    resume:
      "Tenés una cuenta a medio crear: la configuración ya está en la cadena y falta el Smart Wallet.",
    running: "Creando tu cuenta",
    done: "Cuenta creada",
    seedRetry:
      "Alguien registró antes uno de los scripts de la cuenta. Pruebo de nuevo desde otro UTxO: la wallet te va a pedir otra firma.",
  },

  account: {
    label: "Cuenta OneSign",
    active: "Activa",
    address: "Smart Wallet",
    copyAddress:
      "Copiar la dirección del Smart Wallet. Solo para consultarla: los fondos entran con Depositar, y una transferencia directa a ella se pierde para siempre",
    openAddress: "Ver el Smart Wallet en el explorador",
    forget: "Usar otra cuenta",
    download: "Descargar la cuenta",
    downloadHint:
      "Los parámetros de la cuenta, en un archivo. Solo se guardan en este navegador: con el archivo, la cuenta se abre en cualquier otro.",
    keepFile:
      "Se descargó el archivo de la cuenta. Guardalo: es la única forma de abrir esta cuenta en otro navegador.",
    confirmRemove:
      "¿Olvidar esta cuenta en este navegador? Sin su archivo, la app no la puede volver a abrir. Sus fondos y permisos siguen en la cadena.",
    confirmReplace:
      "Ya hay guardada una cuenta con esta dirección, con otros parámetros. ¿Reemplazarla por la que pegaste?",
    close: {
      button: "Cerrar cuenta",
      title: "Cerrar la cuenta OneSign",
      body: "Cierra el Smart Wallet y Settings, y devuelve todo el saldo y los 4 ADA de depósitos de stake a tu wallet. Se necesitan dos firmas.",
      needSoleMember: "Antes de cerrar la cuenta, revocá todos los permisos y sacá al resto de los comercios de los miembros (sin cambios pendientes).",
      submit: "Cerrar cuenta",
      running: "Cerrando la cuenta",
      done: "Cuenta cerrada: los fondos volvieron a tu wallet",
      finishTitle: "¿Estabas cerrando esta cuenta?",
      finishBody:
        "Si se cerró su Smart Wallet y faltó la segunda firma, su Settings todavía guarda algo de ADA. Terminá el cierre para recuperarlo.",
      finish: "Terminar el cierre",
    },
    notFoundTitle: "Esa cuenta no está en preprod",
    notFoundBody:
      "Leí la cadena y no hay un Smart Wallet con estos parámetros. Puede que la cuenta sea de otra red, o que se haya cerrado.",
    errorTitle: "No pude leer la cuenta",
    stale: "No pude actualizar. Muestro la última lectura.",
  },

  balance: {
    title: "Saldo total",
    ada: "ADA de la cuenta",
    permissions: "Permisos",
    permissionsOf: (count: number, max: number) => `${count} de ${max}`,
    deposit: "Depositar",
    pay: "Pagar a alguien",
    updated: (ago: string) => `Actualizado ${ago}`,
  },

  deposit: {
    title: "Depositar en tu cuenta",
    amount: "Monto en tUSDM",
    ada: "ADA para la cuenta (opcional)",
    adaHint: "Si lo dejás vacío, se suma el ADA que la cuenta necesita para guardar sus permisos.",
    help: "Solo vos podés depositar: owner_deposit exige tu firma.",
    submit: "Depositar",
    inWallet: (amount: string) => `Tu wallet tiene ${amount} tUSDM.`,
    preview: (amount: string) => `Vas a depositar: ${amount}`,
    tooMuch: "Es más de lo que tiene tu wallet.",
    running: (amount: string) => `Depositando ${amount}`,
    done: "Depósito confirmado",
  },

  pay: {
    title: "Pagar a alguien",
    recipient: "Dirección de destino",
    amount: "Monto en tUSDM",
    ada: "ADA (opcional)",
    adaAvailable: (amount: string) => `Tu cuenta tiene ${amount}.`,
    preview: (amount: string) => `Vas a pagar: ${amount}`,
    help: "Sale de tu cuenta con tu firma. Los permisos de cobro no cambian.",
    submit: "Pagar",
    available: (amount: string) => `Tu cuenta tiene ${amount} tUSDM.`,
    notAnAmount: "Escribí un monto, por ejemplo 12,5.",
    tooMuch: "Es más de lo que tiene la cuenta.",
    notAnAddress: "Eso no parece una dirección de Cardano.",
    notTestnet: "Esa dirección no es de una red de prueba: tiene que empezar con addr_test1.",
    scriptAddress:
      "Esa es una dirección de script, como el Smart Wallet de una cuenta OneSign: lo que se mande ahí puede no gastarse nunca. Pagá a la dirección de la wallet de la persona.",
    running: (amount: string) => `Pagando ${amount}`,
    done: "Pago confirmado",
  },

  permissions: {
    title: "Permisos de cobro",
    empty: "Nadie puede cobrarte todavía. Cuando te suscribas a un plan, su permiso aparece acá.",
    amountEvery: (amount: string, every: string) => `${amount} ${every}`,
    nextCharge: "Próximo cobro",
    lastCharge: "Último cobro",
    status: {
      chargeable: "El comercio puede cobrar ahora",
      closesIn: (countdown: string) => `El período cierra en ${countdown}`,
      opensIn: (countdown: string) => `En ${countdown}`,
      startsIn: (countdown: string) => `Empieza en ${countdown}`,
      ended: "El permiso terminó",
      notMember: "No puede cobrar por sí solo",
      notMemberHint:
        "Falta aplicar el cambio de miembros (o la co-firma de otro miembro existente). Si abandonaste la suscripción, podés revocar el permiso.",
    },
    lastNever: "Todavía no cobró",
    revoke: "Revocar",
    finish: "Terminar de activar",
    badges: {
      active: "Activo",
      charged: "Cobrado",
      pending: "Pendiente",
      ended: "Terminado",
      revoked: "Revocado",
    },
    pending: {
      title: "Cambio de miembros pendiente",
      adds: (name: string) => `${name} va a poder cobrar cuando se aplique.`,
      removes: (name: string) => `${name} deja de ser miembro cuando se aplique.`,
      appliesIn: (countdown: string) => `Se aplica en ${countdown}`,
      ready: "Listo para aplicar",
      apply: "Aplicar",
      applying: "Aplicando el cambio de miembros",
      applied: "Cambio de miembros aplicado",
    },
    leftover: {
      title: (name: string) => `${name} sigue siendo miembro de la cuenta`,
      body: "Ya no tiene permiso, así que no puede cobrar. Falta proponer el cambio de miembros que lo saca.",
      action: "Sacarlo de los miembros",
    },
    membersPreview: {
      current: "Miembros actuales",
      proposed: "Miembros que vas a proponer",
      owner: "Vos (owner)",
      unknown: "Clave desconocida (sin permiso)",
    },
  },

  revoke: {
    title: (name: string) => `Revocar el permiso de ${name}`,
    body: (name: string) =>
      `Con tu firma, ${name} deja de poder cobrarte en el acto. Después se lo saca de los miembros de tu cuenta, con dos firmas más.`,
    steps: {
      revoke: { title: "Revocar el permiso", body: "Vale desde que entra en un bloque. No mueve plata." },
      propose: {
        title: "Proponer el cambio de miembros",
        body: "Propone la lista de miembros sin el comercio.",
      },
      wait: (delay: string) => ({
        title: `Esperar ${delay}`,
        body: "Es la demora de seguridad de tu cuenta.",
      }),
      apply: { title: "Aplicar el cambio", body: "El comercio deja de ser miembro de tu cuenta." },
    },
    submit: "Revocar",
    revoked: "Revocado. El comercio ya no puede cobrar.",
    rest: "Lo que sigue lo saca de los miembros de tu cuenta: dos firmas más y la demora de seguridad.",
    running: (name: string) => `Revocando el permiso de ${name}`,
    done: (name: string) => `${name} ya no es miembro de tu cuenta`,
  },

  plans: {
    title: "Planes disponibles",
    hint: "Los planes de los dos comercios de la demo.",
    subscribe: "Suscribirme",
    subscribed: "Activo",
    inProgress: "En curso",
    otherTerms: "Este comercio ya tiene otro permiso con términos distintos. Revocalo primero para suscribirte a este plan.",
    needAccount: "Necesitás una cuenta OneSign para suscribirte.",
  },

  subscribe: {
    title: (name: string) => `Suscribirte a ${name}`,
    summary: (amount: string, every: string) =>
      `${amount} ${every}. El comercio cobra solo, hasta ese monto por período, y vos lo revocás cuando quieras.`,
    steps: {
      addPermission: {
        title: "Dar el permiso",
        body: "AddPermission agrega el permiso a tu cuenta. No mueve plata.",
      },
      propose: {
        title: "Proponer al comercio como miembro",
        body: "propose pide sumar la clave del comercio a los miembros de tu cuenta.",
      },
      wait: (delay: string) => ({
        title: `Esperar ${delay}`,
        body: "Es la demora de seguridad de tu cuenta. Hasta que pase, el comercio no puede cobrar por cuenta propia.",
      }),
      apply: {
        title: "Aplicar el cambio",
        body: "apply deja al comercio como miembro. Desde acá puede cobrar el período en curso.",
      },
    },
    submit: "Empezar",
    signatures:
      "Son tres firmas, una por transacción. Podés cerrar esta ventana: lo hecho queda en la cadena y se retoma desde ahí.",
    starts: (clock: string, countdown: string) =>
      `El primer período empieza a las ${clock}, en ${countdown}: para entonces el comercio ya va a poder cobrar.`,
    startsAt: (when: string) => `El primer período empieza el ${when}.`,
    running: (name: string) => `Suscribiéndote a ${name}`,
    done: (name: string) => `Suscripción activa: ${name} ya puede cobrar`,
    active: "Suscripción activa. El comercio puede cobrar cada período, hasta que lo revoques.",
  },

  stepper: {
    done: "Hecho",
    active: "En curso",
    pending: "Pendiente",
    failed: "Falló",
  },

  history: {
    title: "Historial",
    empty: "Todavía no hay movimientos en esta cuenta.",
    latest: (count: number) => `Se muestran los últimos ${count} movimientos.`,
    error: "No pude leer el historial.",
    openTx: "Ver la transacción en el explorador",
    kinds: {
      created: "Cuenta creada",
      deposit: "Depósito",
      charge: (name: string) => `Cobro de ${name}`,
      payment: "Pago",
      paymentTo: (address: string) => `Pago a ${address}`,
      permissionAdded: (name: string) => `Permiso para ${name}`,
      permissionRevoked: (name: string) => `Permiso revocado a ${name}`,
      other: "Movimiento de la cuenta",
    },
  },

  chart: {
    title: "Cobros por período",
    subtitle: (name: string) => `${name}: lo cobrado contra el límite del permiso`,
    charged: "Cobrado",
    limit: "Límite",
    empty: "Cuando un comercio tenga un permiso, vas a ver acá cada período y cuánto cobró.",
    choose: "Permiso",
    period: "Período",
    summary: (amount: string, charged: number, shown: number) =>
      `Cobró ${amount} en ${charged} de ${shown === 1 ? "1 período" : `${shown} períodos`}`,
    lost: "Los períodos sin cobrar se pierden: el comercio no puede cobrarlos después.",
    skipped: (count: number) =>
      count === 1
        ? "No se muestra 1 período sin cobrar."
        : `No se muestran ${count} períodos sin cobrar.`,
    skippedTick: "…",
    lostState: "Perdido",
    open: "En curso",
    chargedPeriods: "Períodos cobrados",
    lostPeriods: "Períodos perdidos",
    of: (shown: number) => `de ${shown}`,
    unit: (period: string, cap: string) =>
      `Cada casilla es un período de ${period}, con un tope de ${cap}.`,
  },

  merchant: {
    customer: {
      title: "Cliente",
      label: "Smart Wallet del cliente",
      choose: "Elegí una cuenta",
      pasteLabel: "Dirección o datos de la cuenta",
      pastePlaceholder: "addr_test1…  o el JSON de la cuenta",
      help: "Pegá la dirección de un cliente que ya cargaste, o los datos públicos de su cuenta.",
      submit: "Leer cuenta",
      unknownAddress:
        "No tengo los datos de esa cuenta. Pedile al cliente los parámetros de su cuenta y pegalos acá.",
      empty: "Elegí o pegá la cuenta de un cliente para ver tu permiso.",
      remove: "Quitar esta cuenta de la lista",
    },
    permission: {
      title: "Tu permiso",
      all: "Permisos de esta cuenta",
      connect: "Conectá la wallet del comercio para ver tu permiso y cobrarlo.",
      none: "Esta wallet no tiene un permiso en esta cuenta.",
      noneAtAll: "Esta cuenta todavía no le dio un permiso a nadie.",
      noneTitle: "Sin permiso en esta cuenta",
      noneBody: "Cuando el cliente se suscriba a tu plan, tu permiso aparece acá.",
      revokedTitle: "El cliente revocó tu permiso",
      revokedBody: (when: string) => `Fue el ${when}. Desde ese bloque ya no podés cobrar.`,
      chargeNothing: "Cobrar",
      balance: "Saldo de la cuenta",
      chargeableNow: "Cobrable ahora",
      closesIn: (countdown: string) => `Cierra en ${countdown}`,
      nextIn: (countdown: string) => `Próximo en ${countdown}`,
      charge: (amount: string) => `Cobrar ${amount}`,
      charging: (amount: string) => `Cobrando ${amount}`,
      charged: (amount: string, period: number) => `Cobro confirmado: ${amount}, período ${period}`,
    },
    reasons: {
      connect: "Conectá la wallet del comercio.",
      notMember:
        "Todavía no sos miembro de esta cuenta: el cliente tiene que aplicar el cambio de miembros.",
      insufficient: (held: string) => `La cuenta no tiene saldo para este cobro: le quedan ${held}.`,
      insufficientAda: (missing: string) =>
        `A la cuenta le faltan ${missing} para el min-ADA del próximo datum. El dueño debe depositar un poco más de ADA.`,
      sample: "Datos de muestra: este botón no envía nada.",
    },
    charges: {
      title: "Cobros hechos",
      empty: "Todavía no hay cobros de este permiso.",
    },
  },

  security: {
    intro: {
      title: "Qué protege una wallet",
      body: "La plata no sale del Smart Wallet de quien paga hasta el momento del cobro. Un comercio tiene un permiso, no la plata: una vez por período puede mover un monto fijo de un token a una dirección. Tres capas revisan cada transacción, y cada una rechaza por su cuenta.",
      cast: "En los ejemplos, A es quien paga, B y C son comercios y D no tiene nada que ver con la wallet.",
    },
    layers: {
      ours: {
        name: "pull_permissions y owner_deposit",
        owner: "De este proyecto",
        body: "Quién mueve cuánto, cuándo y hacia dónde, y cómo cambia la lista de permisos.",
      },
      library: {
        name: "Smart Wallet y Settings",
        owner: "ContractsLibrary v0.2.0, de IOG",
        body: "Que firme un miembro de la wallet y que corra cada script delegado.",
      },
      ledger: {
        name: "El ledger",
        owner: "Cardano",
        body: "Las firmas, la validez contra el slot actual y que cada input exista y se gaste una vez.",
      },
      title: "Tres capas revisan cada transacción",
    },
    hero: {
      tested: (count: number) => `${count} ataques probados.`,
      refused: (count: number) => `${count} rechazados por el nodo.`,
      refusedBy: "Quién los rechazó",
      overlap: "A algunos los frenan dos capas a la vez.",
    },
    attacksTitle: "Ataques probados contra un nodo",
    attacksNote:
      "Cada uno es una transacción entera, firmada y enviada a una devnet. El nodo la rechaza y dice quién.",
    attackLabel: "Ataque",
    ruleLabel: "Lo cierra",
    refusedLabel: "Lo rechaza",
    refusers: {
      pullPermissions: "pull_permissions",
      ownerDeposit: "owner_deposit",
      smartWallet: "Smart Wallet",
      settings: "Settings",
      ledger: "El ledger",
    },
    rejected: "Rechazado",
    attacks: {
      doubleCharge: {
        attack: "B cobra dos veces en el mismo período.",
        rule: "El período de un cobro tiene que ser posterior al último cobrado.",
      },
      overcharge: {
        attack: "B cobra 25 tUSDM con un permiso de 20.",
        rule: "La wallet pierde exactamente el monto del permiso, ni una unidad más.",
      },
      otherAddress: {
        attack: "B manda el cobro a su propia dirección en vez de a la acordada.",
        rule: "El pago va a la dirección que quedó escrita en el permiso.",
      },
      untaggedPayment: {
        attack: "El pago no lleva la marca de la wallet cobrada, o lleva la de otra.",
        rule: "El pago lleva como datum la referencia del UTxO de la wallet que se cobró.",
      },
      feeFromWallet: {
        attack: "B paga la comisión de la transacción con el ADA de la wallet.",
        rule: "Todo lo que no es el monto se queda en la wallet, el ADA incluido.",
      },
      pastPeriod: {
        attack: "B atrasa el reloj para cobrar un período que dejó pasar.",
        rule: "Los dos extremos de la validez caen en un mismo período, y el ledger solo acepta la transacción mientras ese rango contiene el slot actual.",
      },
      rewritePermission: {
        attack: "B se sube el monto o cambia la dirección de pago dentro de su propio cobro.",
        rule: "Un cobro cambia el último período cobrado y nada más del permiso.",
      },
      doubleSatisfaction: {
        attack: "B cobra dos wallets en una transacción y hace un solo pago.",
        rule: "Cada wallet exige un pago marcado con su propio UTxO.",
      },
      otherMember: {
        attack: "C, que es miembro de la wallet, cobra el permiso de B.",
        rule: "Tiene que firmar el comercio al que se le dio ese permiso.",
      },
      ownerRedeemers: {
        attack: "B agrega un permiso, borra el de C o se paga todo, sin la firma de A.",
        rule: "Agregar un permiso, revocarlo y gastar exigen la firma de A.",
      },
      stranger: {
        attack: "D, que no es miembro, intenta cobrar.",
        rule: "Un gasto de la wallet necesita la firma de un miembro, y un cobro, además, un permiso.",
      },
      strangerDeposit: {
        attack: "D deposita, o hace un depósito vacío para reemplazar el UTxO de la wallet.",
        rule: "Un depósito necesita la firma de A.",
      },
      deregister: {
        attack: "D da de baja pull_permissions en una transacción que no toca la wallet.",
        rule: "La baja solo vale mientras el script sale de la wallet, y solo si no quedan comercios entre los miembros.",
      },
      afterRevoke: {
        attack: "B cobra después de que A le revocó el permiso.",
        rule: "Sin permiso no hay cobro, y un cobro armado antes de la revocación gasta un UTxO que ya no existe.",
      },
      afterEnd: {
        attack: "C cobra después del final de su plan.",
        rule: "La validez de un cobro termina antes del final del permiso.",
      },
    },
    allowed: {
      badge: "Permitido",
      title: "Dos comercios, una wallet",
      body: "B y C cobran en el mismo período, cada uno su permiso. La wallet pasa de 100 a 80 y a 70 tUSDM y conserva todo su ADA.",
    },
    cheat: {
      title: "Intentá hacer trampa",
      body: "Cada botón arma una transacción tramposa, la firma con la wallet del comercio y la manda a preprod de verdad. El nodo la rechaza, y acá ves quién la frenó. No cuesta nada: una transacción rechazada no entra en ningún bloque.",
      account: (address: string) => `Contra la cuenta ${address}, la que está elegida en Comercio.`,
      noAccount: "Elegí la cuenta de un cliente en la vista Comercio.",
      noPermission:
        "La wallet conectada no tiene un permiso en esa cuenta. Conectá la wallet del comercio.",
      buttons: {
        chargeTwice: "Cobrar dos veces",
        charge25: "Cobrar 25",
        chargeElsewhere: "Cobrar a otra dirección",
      },
      chargeMore: (amount: string) => `Cobrar ${amount}`,
      questions: {
        chargeTwice: "¿Puede cobrar dos veces en un período?",
        charge25: "¿Puede cobrar más que su permiso?",
        chargeElsewhere: "¿Puede mandar el cobro a otra dirección?",
      },
      running: {
        chargeTwice: "Ataque: cobrar dos veces en el período",
        charge25: "Ataque: cobrar más que el permiso",
        chargeElsewhere: "Ataque: cobrar a otra dirección",
      },
      blockers: {
        notChargedYet:
          "Este período todavía no se cobró. Cobralo desde Comercio y después probá cobrarlo otra vez.",
        nothingMoreToTake:
          "La cuenta no tiene más saldo que el monto del permiso: no hay nada de más para intentar sacar.",
        noOtherAddress: "No tengo otra dirección a la que mandar el cobro.",
      },
      result: {
        refused: "Rechazado por el nodo",
        accepted: "El nodo ACEPTÓ la transacción",
        acceptedBody: "Esto no tendría que pasar nunca: sería una falla del contrato. Guardá el hash.",
        what: {
          chargeTwice: (period: number) => `Segundo cobro del período ${period}.`,
          charge25: (tried: string, limit: string) => `Cobro de ${tried} con un permiso de ${limit}.`,
          chargeElsewhere: (address: string) =>
            `Cobro pagado a ${address} en vez de a la dirección del permiso.`,
        },
        unchanged: (amount: string) => `El saldo de la cuenta no cambió: ${amount} antes y después.`,
        changed: (before: string, after: string) =>
          `El saldo de la cuenta pasó de ${before} a ${after}.`,
      },
    },
  },

  /** What is folded under "Technical detail": keys and addresses, whole. */
  technical: {
    summary: "Detalle técnico",
    merchantKey: "Clave del comercio",
    payee: "Dirección de cobro",
    copy: (what: string) => `Copiar: ${what.toLowerCase()}`,
    open: (what: string) => `Ver en el explorador: ${what.toLowerCase()}`,
  },

  toasts: {
    region: "Avisos",
    dismiss: "Cerrar el aviso",
    technical: "Detalle técnico",
  },

  tx: {
    phase: {
      preparing: "Armando la transacción…",
      waitingChain: "Esperando a la cadena…",
      signing: "Firmá en tu wallet…",
      submitting: "Enviando a preprod…",
      confirming: "Confirmando…",
    },
    gate: {
      noProvider: "Falta configurar el proveedor para enviar transacciones.",
      connect: "Conectá tu wallet para firmar.",
      wrongNetwork: "Cambiá tu wallet a Preprod",
      noKey: "Esa wallet no tiene una clave propia para firmar.",
      notOwner: "Esta cuenta es de otra wallet. Conectá la wallet dueña para firmar.",
      busy: "Hay otra transacción en curso. Esperá a que termine.",
    },
  },

  errors: {
    BLUEPRINT_MISSING:
      "Esta versión no trae los validadores. Corré just build en la raíz del repositorio y recargá.",
    ACCOUNT_NOT_FOUND: "Esa cuenta no está en preprod: no hay un Smart Wallet con esos parámetros.",
    UNEXPECTED_DATUM:
      "El Smart Wallet no tiene la forma que arma OneSign, así que no lo toco para no romperlo.",
    CREDENTIAL_ALREADY_REGISTERED:
      "Alguien registró antes uno de los scripts de tu cuenta. Probá de nuevo: se crea desde otro UTxO y cambia de dirección.",
    NO_SEED_UTXO: "Tu wallet no tiene un UTxO para crear la cuenta. Cargale algo de ADA de prueba.",
    INVALID_PERMISSION: "Ese permiso no es válido y el contrato lo rechazaría.",
    INSUFFICIENT_WALLET_ADA: (missing: string | null) =>
      missing === null
        ? "A la cuenta le falta ADA para guardar el cambio. Depositá un poco más."
        : `A la cuenta le faltan ${missing} tADA para guardar el cambio. Depositalos primero.`,
    INSUFFICIENT_WALLET_FUNDS: "La cuenta no tiene saldo suficiente.",
    NO_PERMISSION: "Esa wallet no tiene un permiso en esta cuenta.",
    TERMS_MISMATCH:
      "Este permiso no es el plan del comercio: cambia el destinatario, el token, el monto o el período. No se cobra.",
    PERMISSION_NOT_STARTED: (countdown: string | null) =>
      countdown === null
        ? "El permiso todavía no empezó."
        : `El permiso todavía no empezó. Empieza en ${countdown}.`,
    PERMISSION_ENDED: "El permiso terminó: ya no se puede cobrar.",
    PERIOD_ALREADY_CHARGED: (countdown: string | null) =>
      countdown === null
        ? "Ya se cobró este período, y era el último."
        : `Ya se cobró este período. El próximo empieza en ${countdown}.`,
    PERIOD_ENDING: (countdown: string | null) =>
      countdown === null
        ? "A este período le queda muy poco y era el último."
        : `A este período le queda muy poco para que el cobro llegue a un bloque. El próximo empieza en ${countdown}.`,
    NOT_A_MEMBER:
      "El comercio todavía no es miembro de la cuenta: falta aplicar el cambio de miembros.",
    MEMBERS_UNCHANGED: "Esos ya son los miembros de la cuenta: no hay nada que proponer.",
    NO_PENDING_CHANGE: "No hay ningún cambio de miembros para aplicar.",
    TOO_EARLY_TO_APPLY: (countdown: string | null) =>
      countdown === null
        ? "Todavía no se puede aplicar el cambio."
        : `Todavía no se puede aplicar el cambio. Falta ${countdown}.`,
    EXCESSIVE_FEE:
      "La comisión o el colateral calculados por el proveedor superan el límite de seguridad. La transacción no se envió a firmar.",
    INVALID_ARGUMENT: "Alguno de los datos no es válido.",
    providerUnreachable:
      "No llego al proveedor de preprod. Revisá tu conexión y la clave de frontend/.env, y probá de nuevo.",
    providerRejectedKey:
      "El proveedor rechazó la clave. Revisá VITE_PROVIDER_API_KEY en frontend/.env: tiene que ser de preprod.",
    providerRateLimited: "El proveedor está limitando los pedidos. Esperá unos segundos.",
    providerFailed: (status: number) => `El proveedor respondió con un error (${status}).`,
    providerBehind:
      "El proveedor todavía no muestra la última transacción confirmada. Esperá unos segundos y probá de nuevo.",
    walletDeclined: "Rechazaste el pedido en la wallet.",
    walletFailed: "La wallet no respondió como se esperaba. Abrila y probá de nuevo.",
    signDeclined: "Cancelaste la firma",
    missingSignatures: "La wallet conectada no es la que tiene que firmar esta transacción.",
    rejected: "El nodo rechazó la transacción. No se hizo ningún cambio.",
    rejectedBy: (who: string) => `${who} rechazó la transacción. No se hizo ningún cambio.`,
    rejectedByScript: "Un contrato rechazó la transacción. No se hizo ningún cambio.",
    rejectedByRule: (rule: string) =>
      `El ledger rechazó la transacción (${rule}). No se hizo ningún cambio.`,
    ledger: {
      outsideValidity:
        "La transacción llegó fuera de su ventana de validez: se firmó tarde, o el período cerró antes. No se hizo ningún cambio; probá de nuevo.",
      badInputs:
        "Uno de los fondos de la transacción ya se había gastado: la cuenta o tu wallet cambiaron recién. Probá de nuevo.",
    },
    submitFailed: "No pude enviar la transacción. Probá de nuevo: no se paga dos veces.",
    txExpired:
      "La transacción no entró en un bloque antes de vencer. No se hizo ningún cambio: probá de nuevo.",
    txNotConfirmed:
      "Pasaron 5 minutos y la transacción todavía no aparece en la cadena. Puede entrar igual: mirala en el explorador antes de repetirla.",
    walletEmpty:
      "No encuentro fondos de tu wallet en Preprod. Revisá que esté en Preprod (no en Preview) y que tenga ADA de prueba.",
    walletShort: (missing: string | null) =>
      missing === null
        ? "Tu wallet no tiene fondos suficientes para esta transacción."
        : `A tu wallet le faltan ${missing} para esta transacción.`,
    noCollateral:
      "Tu wallet no tiene con qué poner el colateral: necesita unos 5 tADA libres, sin otros tokens.",
    wouldBeRefused: "El contrato rechazaría esta transacción, así que no la envié.",
    wouldBeRefusedBy: (who: string) => `${who} rechazaría esta transacción, así que no la envié.`,
    stateChanged: "La cuenta o tu wallet cambiaron mientras armaba la transacción. Probá de nuevo.",
    buildFailed: "No pude armar la transacción.",
    aborted: "Operación interrumpida.",
    unknown: "Algo falló y no sé qué. Probá de nuevo.",
  },
};

export type Messages = typeof es;
