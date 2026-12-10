// Text for each language. The app passes the Mac's preferred language to localize():
// a web view would otherwise stay in English, since the app itself has no localizations.
const STRINGS = {
    en: {
        unknown: "You can turn on Quick Access’s extension in the Extensions section of Safari Settings.",
        on: "Quick Access’s extension is currently on. You can turn it off in the Extensions section of Safari Settings.",
        off: "Quick Access’s extension is currently off. You can turn it on in the Extensions section of Safari Settings.",
        openSettings: "Quit and Open Safari Settings…",
        history: "To search your Safari history and bookmarks, give Quick Access Full Disk Access: click +, choose Quick Access in Applications, and turn it on.",
        openFullDiskAccess: "Open Full Disk Access Settings…",
    },
    fr: {
        unknown: "Vous pouvez activer l’extension Quick Access dans la section Extensions des réglages de Safari.",
        on: "L’extension Quick Access est activée. Vous pouvez la désactiver dans la section Extensions des réglages de Safari.",
        off: "L’extension Quick Access est désactivée. Vous pouvez l’activer dans la section Extensions des réglages de Safari.",
        openSettings: "Quitter et ouvrir les réglages de Safari…",
        history: "Pour chercher dans votre historique et vos signets Safari, donnez l’Accès complet au disque à Quick Access : cliquez sur +, choisissez Quick Access dans Applications et activez-le.",
        openFullDiskAccess: "Ouvrir les réglages d’Accès complet au disque…",
    },
    es: {
        unknown: "Puedes activar la extensión Quick Access en la sección Extensiones de los ajustes de Safari.",
        on: "La extensión Quick Access está activada. Puedes desactivarla en la sección Extensiones de los ajustes de Safari.",
        off: "La extensión Quick Access está desactivada. Puedes activarla en la sección Extensiones de los ajustes de Safari.",
        openSettings: "Salir y abrir los ajustes de Safari…",
        history: "Para buscar en tu historial y tus marcadores de Safari, da a Quick Access Acceso total al disco: haz clic en +, elige Quick Access en Aplicaciones y actívalo.",
        openFullDiskAccess: "Abrir los ajustes de Acceso total al disco…",
    },
    it: {
        unknown: "Puoi attivare l’estensione Quick Access nella sezione Estensioni delle impostazioni di Safari.",
        on: "L’estensione Quick Access è attiva. Puoi disattivarla nella sezione Estensioni delle impostazioni di Safari.",
        off: "L’estensione Quick Access non è attiva. Puoi attivarla nella sezione Estensioni delle impostazioni di Safari.",
        openSettings: "Esci e apri le impostazioni di Safari…",
        history: "Per cercare nella cronologia e nei segnalibri di Safari, concedi a Quick Access l’Accesso completo al disco: fai clic su +, scegli Quick Access in Applicazioni e attivalo.",
        openFullDiskAccess: "Apri le impostazioni di Accesso completo al disco…",
    },
};

let strings = STRINGS.en;

function localize(language) {
    const code = String(language || navigator.language).toLowerCase().split(/[-_]/)[0];
    strings = STRINGS[code] ?? STRINGS.en;
    document.documentElement.lang = STRINGS[code] ? code : "en";
    for (const node of document.querySelectorAll("[data-text]")) node.textContent = strings[node.dataset.text];
}

function show(enabled) {
    if (typeof enabled === "boolean") {
        document.body.classList.toggle("state-on", enabled);
        document.body.classList.toggle("state-off", !enabled);
    } else {
        document.body.classList.remove("state-on");
        document.body.classList.remove("state-off");
    }
}

document.querySelector("button.open-preferences").addEventListener("click", () => {
    webkit.messageHandlers.controller.postMessage("open-preferences");
});
document.querySelector("button.open-full-disk-access").addEventListener("click", () => {
    webkit.messageHandlers.controller.postMessage("open-full-disk-access");
});

localize();
