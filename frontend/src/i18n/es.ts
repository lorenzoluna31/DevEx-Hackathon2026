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
    availableIn6b: "Disponible en 6b",
    close: "Cerrar",
    cancel: "Cancelar",
    retry: "Reintentar",
    loading: "Cargando…",
    refresh: "Actualizar",
    merchant: (shortKey: string) => `Comercio ${shortKey}`,
    period: (number: number) => `Período ${number}`,
    viewInExplorer: "Ver en el explorador",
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

  header: {
    language: "Idioma",
    connect: "Conectar wallet",
    network: {
      live: "Preprod · Live",
      connecting: "Preprod · Conectando",
      offline: "Preprod · Sin conexión",
      unconfigured: "Preprod · Sin provider",
    },
    block: (height: string) => `Último bloque: ${height}`,
  },

  wallet: {
    title: "Conectar wallet",
    intro:
      "Elegí una wallet instalada en este navegador. OneSign lee tu dirección y tu saldo; en esta versión todavía no firma nada.",
    none: "No encontré wallets en este navegador. Instalá Lace, Eternl o Nami, pasala a preprod y buscá de nuevo.",
    rescan: "Buscar de nuevo",
    connecting: (name: string) => `Aprobá la conexión en ${name}…`,
    connected: (name: string) => `Wallet conectada: ${name}`,
    disconnected: "Wallet desconectada",
    wrongNetwork: "Esa wallet está en mainnet. Pasala a preprod y conectala de nuevo.",
    menu: "Wallet conectada",
    copyAddress: "Copiar dirección",
    addressCopied: "Dirección copiada",
    copyFailed: "No se pudo copiar. Seleccioná el texto y copialo a mano.",
    disconnect: "Desconectar",
    balance: "Saldo",
  },

  setup: {
    providerTitle: "Falta configurar cómo leer la cadena",
    missingKey:
      "Copiá frontend/.env.example a frontend/.env, completá VITE_PROVIDER_API_KEY con una key de preprod y reiniciá npm run dev.",
    unknownProvider: (value: string) =>
      `VITE_PROVIDER dice "${value}". Los providers que conozco son demeter y blockfrost.`,
    wrongNetwork:
      "La key de Blockfrost no es de preprod: un project id de preprod empieza con \"preprod\".",
    blueprintTitle: "Este build no trae los validadores",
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
        "La dirección del registro no es la que dan sus parámetros con los validadores de este build. El registro se hizo con otros validadores.",
      invalidParameters: "Los parámetros de la cuenta no son válidos.",
      blueprintMissing:
        "Este build no trae los validadores, así que no puedo derivar la cuenta. Corré just build y recargá.",
    },
  },

  createAccount: {
    title: "Crear tu cuenta OneSign",
    intro: "Son dos transacciones que firmás vos. Ninguna le da permisos a nadie.",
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
  },

  account: {
    label: "Cuenta OneSign",
    active: "Active",
    address: "Smart Wallet",
    copyAddress: "Copiar la dirección del Smart Wallet",
    forget: "Usar otra cuenta",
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
    help: "Solo vos podés depositar: owner_deposit exige tu firma.",
    submit: "Depositar",
  },

  pay: {
    title: "Pagar a alguien",
    recipient: "Dirección de destino",
    amount: "Monto en tUSDM",
    help: "Sale de tu cuenta con tu firma. Los permisos de cobro no cambian.",
    submit: "Pagar",
    available: (amount: string) => `Tu cuenta tiene ${amount} tUSDM.`,
    notAnAmount: "Escribí un monto, por ejemplo 12,5.",
    tooMuch: "Es más de lo que tiene la cuenta.",
    notAnAddress: "Eso no parece una dirección de Cardano.",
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
      notMember: "Todavía no puede cobrar",
      notMemberHint: "Falta aplicar el cambio de miembros",
    },
    lastNever: "Todavía no cobró",
    revoke: "Revocar",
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
    },
  },

  revoke: {
    title: (name: string) => `Revocar el permiso de ${name}`,
    body: (name: string) =>
      `Con tu firma, ${name} deja de poder cobrarte en el acto. Después se propone sacarlo de los miembros de tu cuenta.`,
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
  },

  plans: {
    title: "Planes disponibles",
    subscribe: "Suscribirme",
    subscribed: "Activo",
    merchant: "Comercio",
    payee: "Cobra en",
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
        body: "Es la demora de seguridad de tu cuenta. Hasta que pase, el comercio no puede cobrar.",
      }),
      apply: {
        title: "Aplicar el cambio",
        body: "apply deja al comercio como miembro. Desde acá puede cobrar el período en curso.",
      },
    },
    submit: "Empezar",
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
    summary: (charged: string, limit: string, symbol: string) =>
      `Cobrado ${charged} de ${limit} ${symbol} posibles`,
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
      payee: "Se paga a",
      balance: "Saldo de la cuenta",
      chargeableNow: "Cobrable ahora",
      closesIn: (countdown: string) => `Cierra en ${countdown}`,
      nextIn: (countdown: string) => `Próximo en ${countdown}`,
      charge: (amount: string) => `Cobrar ${amount}`,
    },
    reasons: {
      connect: "Conectá la wallet del comercio.",
      notMember:
        "Todavía no sos miembro de esta cuenta: el cliente tiene que aplicar el cambio de miembros.",
      insufficient: (held: string) => `La cuenta no tiene saldo para este cobro: le quedan ${held}.`,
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
      body: "Cada botón va a armar la transacción tramposa con la wallet del comercio, mandarla a preprod y mostrar quién la rechaza.",
      buttons: {
        chargeTwice: "Cobrar dos veces",
        charge25: "Cobrar 25",
        chargeElsewhere: "Cobrar a otra dirección",
      },
    },
  },

  toasts: {
    region: "Avisos",
    dismiss: "Cerrar el aviso",
  },

  errors: {
    BLUEPRINT_MISSING:
      "Este build no trae los validadores. Corré just build en la raíz del repositorio y recargá.",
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
    INVALID_ARGUMENT: "Alguno de los datos no es válido.",
    providerUnreachable:
      "No llego al provider de preprod. Revisá tu conexión y la key de frontend/.env, y probá de nuevo.",
    providerRejectedKey:
      "El provider rechazó la key. Revisá VITE_PROVIDER_API_KEY en frontend/.env: tiene que ser de preprod.",
    providerRateLimited: "El provider está limitando los pedidos. Esperá unos segundos.",
    providerFailed: (status: number) => `El provider respondió con un error (${status}).`,
    walletDeclined: "Rechazaste el pedido en la wallet.",
    walletFailed: "La wallet no respondió como se esperaba. Abrila y probá de nuevo.",
    unknown: "Algo falló y no sé qué. Probá de nuevo.",
  },
};

export type Messages = typeof es;
