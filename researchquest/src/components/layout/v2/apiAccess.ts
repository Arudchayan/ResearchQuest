/** Off unless the build says otherwise; the panel's code is then left out of the bundle. */
export const apiAccessEnabled = import.meta.env.VITE_ENABLE_API_KEY_SETTINGS === "true";
