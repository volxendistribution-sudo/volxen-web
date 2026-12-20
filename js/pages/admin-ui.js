(function () {
    "use strict";

    var body = document.body;
    var sidebar = document.getElementById("admSidebar");
    var scrim = document.getElementById("admSidebarScrim");
    var menuBtn = document.getElementById("admMenuBtn");
    var closeBtn = document.getElementById("admSidebarClose");
    var nav = document.querySelector(".t");
    var view = document.getElementById("v");
    var searchInput = document.getElementById("admSearchInput");
    var searchEmpty = document.getElementById("admSearchEmpty");
    var bell = document.getElementById("admBell");
    var bellCount = document.getElementById("admBellCount");
    var avatar = document.getElementById("admAvatar");
    var accountMenu = document.getElementById("admAccountMenu");
    var userName = document.getElementById("admUserName");
    var userEmail = document.getElementById("admUserEmail");
    var userInitial = document.getElementById("admAvatarInitial");
    var dateEl = document.getElementById("admDate");
    var ad = document.getElementById("ad");
    var currentKey = "p";
    var hiddenCards = [];
    var lastFocus = null;

    function normalize(value) {
        return String(value || "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "");
    }

    function setDate() {
        if (!dateEl) return;
        try {
            var text = new Intl.DateTimeFormat("es-ES", {
                weekday: "long",
                day: "numeric",
                month: "long"
            }).format(new Date());
            dateEl.textContent = text.charAt(0).toUpperCase() + text.slice(1);
        } catch (e) {
            dateEl.textContent = "Panel administrativo";
        }
    }

    function renderUser(user) {
        if (!user) return;
        var meta = user.metadata || user.user_metadata || {};
        var email = user.email || "";
        var name = [user.nombre, user.apellidos].filter(Boolean).join(" ").trim();
        if (!name) {
            name = [meta.nombre, meta.apellidos].filter(Boolean).join(" ").trim();
        }
        if (!name && email) name = email.split("@")[0];
        name = name || "Administrador";

        if (userName) userName.textContent = name;
        if (userEmail) userEmail.textContent = email || "Sesión activa";
        if (userInitial) userInitial.textContent = name.charAt(0).toUpperCase();
        if (avatar) avatar.setAttribute("aria-label", "Sesión de " + name);
    }

    function closeAccountMenu() {
        if (!accountMenu) return;
        accountMenu.hidden = true;
        if (avatar) avatar.setAttribute("aria-expanded", "false");
    }

    function openSidebar() {
        if (!sidebar) return;
        lastFocus = document.activeElement;
        sidebar.classList.add("is-open");
        if (scrim) scrim.hidden = false;
        if (menuBtn) menuBtn.setAttribute("aria-expanded", "true");
        body.classList.add("adm-nav-open");
        if (closeBtn) closeBtn.focus();
    }

    function closeSidebar() {
        if (!sidebar) return;
        var wasOpen = sidebar.classList.contains("is-open");
        sidebar.classList.remove("is-open");
        if (scrim) scrim.hidden = true;
        if (menuBtn) menuBtn.setAttribute("aria-expanded", "false");
        body.classList.remove("adm-nav-open");
        if (wasOpen && lastFocus && typeof lastFocus.focus === "function") {
            lastFocus.focus();
        }
    }

    function setActive(key) {
        currentKey = key || currentKey;
        if (!nav) return;
        Array.prototype.forEach.call(nav.querySelectorAll("button"), function (btn) {
            var btnKey = btn.id === "tq" ? "q" : btn.getAttribute("data-adm-tab");
            var active = btnKey === currentKey;
            btn.classList.toggle("is-active", active);
            if (active) {
                btn.setAttribute("aria-current", "page");
            } else {
                btn.removeAttribute("aria-current");
            }
        });
    }

    function restoreSearchCards() {
        hiddenCards.forEach(function (card) {
            if (card && card.isConnected) card.hidden = false;
        });
        hiddenCards = [];
    }

    function clearSearch() {
        if (searchInput && searchInput.value) searchInput.value = "";
        restoreSearchCards();
        if (searchEmpty) searchEmpty.hidden = true;
    }

    function applySearch() {
        if (!searchInput || !view) return;
        restoreSearchCards();
        var query = normalize(searchInput.value.trim());
        if (!query) {
            if (searchEmpty) searchEmpty.hidden = true;
            return;
        }

        var cards = Array.prototype.filter.call(view.querySelectorAll(".r"), function (el) {
            return !el.querySelector(".r") && !el.hidden;
        });
        var matches = 0;

        cards.forEach(function (card) {
            if (normalize(card.textContent).indexOf(query) !== -1) {
                matches += 1;
            } else {
                card.hidden = true;
                hiddenCards.push(card);
            }
        });

        if (searchEmpty) searchEmpty.hidden = cards.length === 0 || matches > 0;
    }

    function syncBell() {
        if (!bellCount || !bell) return;
        var tq = document.getElementById("tq");
        var count = 0;
        if (tq) {
            var match = String(tq.textContent || "").match(/\((\d+)\)/);
            if (match) count = parseInt(match[1], 10) || 0;
        }
        if (count > 0) {
            bellCount.textContent = count > 99 ? "99+" : String(count);
            bellCount.hidden = false;
            bell.setAttribute("aria-label", "Consultas: " + count + " nuevas");
        } else {
            bellCount.hidden = true;
            bell.setAttribute("aria-label", "Consultas");
        }
    }

    setDate();
    setActive(currentKey);
    syncBell();

    if (typeof window.tab === "function") {
        var nativeTab = window.tab;
        window.tab = function (key) {
            var result;
            try {
                result = nativeTab.apply(this, arguments);
            } finally {
                setActive(key);
                clearSearch();
                closeSidebar();
            }
            return result;
        };
    }

    if (typeof window.abrirPanel === "function") {
        var nativeOpenPanel = window.abrirPanel;
        window.abrirPanel = function (session) {
            if (session && session.user) renderUser(session.user);
            return nativeOpenPanel.apply(this, arguments);
        };
    }

    if (ad && ad.style.display !== "none" && window.VXAUTH && typeof window.VXAUTH.getSession === "function") {
        window.VXAUTH.getSession().then(function (session) {
            if (session && session.user) renderUser(session.user);
        }).catch(function () {});
    }

    if (menuBtn) {
        menuBtn.addEventListener("click", function () {
            if (sidebar && sidebar.classList.contains("is-open")) {
                closeSidebar();
            } else {
                openSidebar();
            }
            closeAccountMenu();
        });
    }

    if (closeBtn) closeBtn.addEventListener("click", closeSidebar);
    if (scrim) scrim.addEventListener("click", closeSidebar);

    if (nav) {
        nav.addEventListener("click", function (event) {
            var btn = event.target.closest("button");
            if (!btn || !nav.contains(btn)) return;
            var key = btn.id === "tq" ? "q" : btn.getAttribute("data-adm-tab");
            if (key) {
                setActive(key);
                clearSearch();
            }
            closeSidebar();
        });
    }

    if (avatar && accountMenu) {
        avatar.addEventListener("click", function (event) {
            event.stopPropagation();
            var open = accountMenu.hidden;
            accountMenu.hidden = !open;
            avatar.setAttribute("aria-expanded", open ? "true" : "false");
        });

        accountMenu.addEventListener("click", function (event) {
            var btn = event.target.closest("button");
            if (btn) closeAccountMenu();
        });
    }

    document.addEventListener("click", function (event) {
        if (!accountMenu || accountMenu.hidden) return;
        if (avatar && avatar.contains(event.target)) return;
        if (accountMenu.contains(event.target)) return;
        closeAccountMenu();
    });

    document.addEventListener("keydown", function (event) {
        if (event.key !== "Escape") return;
        closeAccountMenu();
        if (sidebar && sidebar.classList.contains("is-open")) closeSidebar();
        if (searchInput && document.activeElement === searchInput) clearSearch();
    });

    var logoutButtons = document.querySelectorAll(".adm-sidebar-logout, .adm-account-menu button");
    Array.prototype.forEach.call(logoutButtons, function (btn) {
        btn.addEventListener("click", function () {
            closeSidebar();
            closeAccountMenu();
        });
    });

    if (bell) {
        bell.addEventListener("click", function () {
            closeAccountMenu();
            closeSidebar();
            if (typeof window.tab === "function") window.tab("q");
        });
    }

    if (searchInput) {
        searchInput.addEventListener("input", applySearch);
        searchInput.addEventListener("keydown", function (event) {
            if (event.key === "Escape") clearSearch();
        });
    }

    if (view && typeof MutationObserver === "function") {
        new MutationObserver(function () {
            clearSearch();
        }).observe(view, { childList: true });
    }

    if (nav && typeof MutationObserver === "function") {
        new MutationObserver(function () {
            syncBell();
        }).observe(nav, { childList: true, subtree: true, characterData: true });
    }

    if (window.matchMedia) {
        var desktop = window.matchMedia("(min-width: 1024px)");
        var onDesktop = function (event) {
            if (event.matches) closeSidebar();
        };
        if (typeof desktop.addEventListener === "function") {
            desktop.addEventListener("change", onDesktop);
        } else if (typeof desktop.addListener === "function") {
            desktop.addListener(onDesktop);
        }
    }
})();
