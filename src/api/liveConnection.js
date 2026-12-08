// Used as `beforeConnect` by every STOMP client (the live updates). The server refuses a live
// connection without a valid login token, so this adds it to the CONNECT frame. It runs before
// every connection attempt, including automatic reconnects, so after logging in again the next
// attempt picks up the new token from storage.
export const addLoginToken = (client) => {
  const token = localStorage.getItem('jwtToken');
  client.connectHeaders = token ? { Authorization: `Bearer ${token}` } : {};
};
