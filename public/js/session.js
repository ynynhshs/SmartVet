// Shared session storage for SmartVet.
// The access token is persisted so a page refresh or a new tab stays signed in.
(function (global) {
    'use strict';

    const TOKEN_KEY = 'smartvetAccessToken';
    const USER_KEY = 'smartvetUser';
    // Remembers which owner account has a PIN so the login page can offer a
    // fast PIN unlock on the next visit.
    const PIN_ACCOUNT_KEY = 'smartvetPinAccount';

    /**
     * Reads a key from the given storage wrapper, returning null instead of
     * throwing when storage is unavailable (for example in private browsing).
     */
    function safeGet(storage, key) {
        try {
            return storage.getItem(key);
        } catch (error) {
            return null;
        }
    }

    /**
     * Writes a key to the given storage wrapper and swallows any quota or
     * privacy-mode failure so callers never have to handle it.
     */
    function safeSet(storage, key, value) {
        try {
            storage.setItem(key, value);
        } catch (error) {
            // Storage can be unavailable in private browsing mode.
        }
    }

    /**
     * Removes a key from the given storage wrapper, ignoring storage that is
     * unavailable or blocked.
     */
    function safeRemove(storage, key) {
        try {
            storage.removeItem(key);
        } catch (error) {
            // Ignore unavailable storage.
        }
    }

    // Older builds handed the token over in sessionStorage. Migrate it once so
    // an existing session survives the upgrade without another sign-in.
    /**
     * Reads a key from localStorage, falling back to a legacy sessionStorage
     * copy and migrating it into localStorage when one is found.
     */
    function read(key) {
        let value = safeGet(global.localStorage, key);
        if (!value) {
            value = safeGet(global.sessionStorage, key);
            if (value) {
                safeSet(global.localStorage, key, value);
            }
        }
        return value;
    }

    /**
     * Persists a key to localStorage and clears any sessionStorage leftover so
     * the two stores never disagree.
     */
    function write(key, value) {
        safeSet(global.localStorage, key, value);
        safeRemove(global.sessionStorage, key);
    }

    /**
     * Clears a key from both localStorage and sessionStorage.
     */
    function remove(key) {
        safeRemove(global.localStorage, key);
        safeRemove(global.sessionStorage, key);
    }

    global.SmartVetSession = {
        /** Returns the persisted access token, or null when signed out. */
        getToken() {
            return read(TOKEN_KEY);
        },

        /**
         * Returns the cached signed-in user object, or null when the cached
         * value is missing or is not valid JSON.
         */
        getUser() {
            const raw = read(USER_KEY);
            if (!raw) return null;

            try {
                return JSON.parse(raw);
            } catch (error) {
                return null;
            }
        },

        /**
         * Stores the access token (required, must be a non-empty string) and
         * optionally the user object; both are kept in localStorage.
         */
        save(token, user) {
            if (typeof token !== 'string' || token.length === 0) {
                throw new Error('A valid access token is required.');
            }

            write(TOKEN_KEY, token);

            if (user) {
                safeSet(global.localStorage, USER_KEY, JSON.stringify(user));
                safeRemove(global.sessionStorage, USER_KEY);
            }
        },

        /** Removes the token and cached user, leaving the PIN account intact. */
        clear() {
            remove(TOKEN_KEY);
            remove(USER_KEY);
        },

        /**
         * Returns the remembered owner account ({ email, fullName }) for the
         * login page's PIN unlock, or null when it is missing or malformed.
         */
        getPinAccount() {
            const raw = read(PIN_ACCOUNT_KEY);
            if (!raw) return null;

            try {
                const parsed = JSON.parse(raw);

                if (!parsed || typeof parsed.email !== 'string' || parsed.email.length === 0) {
                    return null;
                }

                return {
                    email: parsed.email,
                    fullName: typeof parsed.fullName === 'string' ? parsed.fullName : ''
                };
            } catch (error) {
                return null;
            }
        },

        /**
         * Remembers an owner account's email and full name for the PIN unlock,
         * throwing when no usable email is supplied.
         */
        savePinAccount(user) {
            if (!user || typeof user.email !== 'string' || user.email.length === 0) {
                throw new Error('A saved account requires an email address.');
            }

            write(PIN_ACCOUNT_KEY, JSON.stringify({
                email: user.email,
                fullName: String(user.fullName || '')
            }));
        },

        /** Forgets the remembered PIN account so the login page stops offering the fast unlock. */
        clearPinAccount() {
            remove(PIN_ACCOUNT_KEY);
        }
    };

    let modalSequence = 0;
    let modalStylesAdded = false;
    let modalQueue = Promise.resolve();

    function ensureModalStyles() {
        if (modalStylesAdded || !document.head) return;
        modalStylesAdded = true;

        const style = document.createElement('style');
        style.id = 'smartvet-modal-styles';
        style.textContent = `
            .smartvet-generated-modal {
                width: min(460px, calc(100vw - 32px));
                max-width: 460px;
                border: 1px solid #d9e1ea;
                border-radius: 14px;
                padding: 22px;
                color: #17324d;
                background: #ffffff;
                box-shadow: 0 24px 70px rgba(15, 35, 55, 0.28);
            }
            .smartvet-generated-modal::backdrop {
                background: rgba(15, 35, 55, 0.48);
            }
            .smartvet-generated-modal h2 {
                margin: 0 0 12px;
                font-size: 1.2rem;
                line-height: 1.3;
            }
            .smartvet-generated-modal p {
                margin: 0;
                line-height: 1.5;
                white-space: pre-wrap;
                overflow-wrap: anywhere;
            }
            .smartvet-generated-modal input {
                display: block;
                width: 100%;
                box-sizing: border-box;
                margin-top: 14px;
                padding: 10px 12px;
                border: 1px solid #b9c7d4;
                border-radius: 8px;
                font: inherit;
                color: inherit;
                background: #ffffff;
            }
            .smartvet-generated-modal-actions {
                display: flex;
                justify-content: flex-end;
                gap: 10px;
                margin-top: 20px;
            }
            .smartvet-generated-modal-actions button {
                min-height: 40px;
                padding: 8px 16px;
                border: 1px solid #b9c7d4;
                border-radius: 8px;
                font: inherit;
                cursor: pointer;
                color: #17324d;
                background: #ffffff;
            }
            .smartvet-generated-modal-actions button[data-modal-confirm] {
                border-color: #236a54;
                color: #ffffff;
                background: #236a54;
            }
        `;
        document.head.appendChild(style);
    }

    function enqueueModal(options = {}) {
        const result = modalQueue.then(() => openModal(options));
        modalQueue = result.then(() => undefined, () => undefined);
        return result;
    }

    function openModal(options = {}) {
        const type = options.type === 'confirm' || options.type === 'prompt'
            ? options.type
            : 'alert';
        const message = options.message === null || options.message === undefined
            ? ''
            : String(options.message);
        const cancelValue = type === 'prompt' ? null : type === 'confirm' ? false : undefined;

        return new Promise((resolve) => {
            ensureModalStyles();

            const idBase = `smartvet-modal-${++modalSequence}`;
            const previouslyFocused = document.activeElement;
            const dialog = document.createElement('dialog');
            const title = document.createElement('h2');
            const messageElement = document.createElement('p');
            const actions = document.createElement('div');
            const confirmButton = document.createElement('button');
            let cancelButton = null;
            let input = null;
            let finished = false;

            dialog.className = 'smartvet-generated-modal';
            dialog.setAttribute('aria-labelledby', `${idBase}-title`);
            dialog.setAttribute('aria-describedby', `${idBase}-message`);

            title.id = `${idBase}-title`;
            title.textContent = options.title || 'SmartVet';
            messageElement.id = `${idBase}-message`;
            messageElement.textContent = message;
            actions.className = 'smartvet-generated-modal-actions';

            confirmButton.type = 'button';
            confirmButton.dataset.modalConfirm = '';
            confirmButton.textContent = options.confirmLabel ||
                (type === 'alert' ? 'OK' : type === 'prompt' ? 'OK' : 'Confirm');

            function finish(value) {
                if (finished) return;
                finished = true;
                if (dialog.open && typeof dialog.close === 'function') dialog.close();
                dialog.remove();
                if (
                    previouslyFocused &&
                    document.contains(previouslyFocused) &&
                    typeof previouslyFocused.focus === 'function'
                ) {
                    previouslyFocused.focus();
                }
                resolve(value);
            }

            confirmButton.addEventListener('click', () => {
                finish(type === 'prompt' ? input.value : type === 'confirm' ? true : undefined);
            });

            if (type !== 'alert') {
                cancelButton = document.createElement('button');
                cancelButton.type = 'button';
                cancelButton.textContent = options.cancelLabel || 'Cancel';
                cancelButton.addEventListener('click', () => finish(cancelValue));
                actions.appendChild(cancelButton);
            }
            actions.appendChild(confirmButton);

            dialog.appendChild(title);
            dialog.appendChild(messageElement);

            if (type === 'prompt') {
                input = document.createElement('input');
                input.type = 'text';
                input.value = options.defaultValue === null || options.defaultValue === undefined
                    ? ''
                    : String(options.defaultValue);
                input.autocomplete = 'off';
                input.addEventListener('keydown', (event) => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        confirmButton.click();
                    }
                });
                dialog.appendChild(input);
            }

            dialog.appendChild(actions);
            dialog.addEventListener('cancel', (event) => {
                event.preventDefault();
                finish(cancelValue);
            });
            dialog.addEventListener('click', (event) => {
                if (event.target === dialog) finish(cancelValue);
            });

            document.body.appendChild(dialog);
            if (typeof dialog.showModal === 'function') dialog.showModal();
            else dialog.setAttribute('open', '');

            if (input) input.focus();
            else confirmButton.focus();
        });
    }

    global.SmartVetModal = {
        alert(message, options = {}) {
            return enqueueModal({ ...options, type: 'alert', message });
        },
        confirm(message, options = {}) {
            return enqueueModal({ ...options, type: 'confirm', message });
        },
        prompt(message, options = {}) {
            if (typeof options === 'string') options = { defaultValue: options };
            return enqueueModal({ ...options, type: 'prompt', message });
        }
    };
})(window);
