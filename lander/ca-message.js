// Who may change the contract address, and the exact words their wallet signs. Shared by the admin page and the server.
export const ADMIN = '4rsNgseEoMmjfqN4Dwj7XTpkadckbrhJrDp8jp3RKQMZ';
export const words = (ca, time) => `Blud admin (blud.dev)\n\nShow this contract address on the site:\n${ca || 'none, take it down'}\n\nTime: ${new Date(time).toISOString()}\n\nThis is only a signature. It costs nothing and moves no money.`;
