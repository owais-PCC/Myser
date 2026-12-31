// An invite link must survive signing in, which leaves the site for Google or Apple and comes
// back to the start page. The token waits in this tab only, and is forgotten when it closes.
const KEY = 'myser.invite';

export const keptInvite = () => sessionStorage.getItem(KEY);
export const keepInvite = (token: string) => sessionStorage.setItem(KEY, token);
export const forgetInvite = () => sessionStorage.removeItem(KEY);
