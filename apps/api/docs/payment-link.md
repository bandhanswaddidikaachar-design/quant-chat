# Payment link message

A chat message that carries a link to a payment page. QuantChat does not take, hold, confirm or record payments.

**Status: refused on every new send and forward.** The plan review advised holding payment links until the
owner's legal go-ahead, so admission rejects `msgType: 19` with code 400 "Unsupported message type" on
`POST im/chat/msg` and on forwarding (`im/room/mergeMessage`). There is no flag, switch or config to enable it.
Messages already stored as type 19 still read back and show the "[Payment link]" preview.

The type and wire shape below are kept for stored history and for validation when a hold is lifted:

Send with `POST im/chat/msg`, `msgType: 19`, `body: {url, note?}` (`note` max 100). It arrives as `message.type` 19
with the same body; the conversation preview reads "[Payment link]".

`url` must be `https`, without user info or port, and its host exactly one of: `razorpay.me`, `rzp.io`,
`pages.razorpay.com`, `buy.stripe.com`, `paypal.me`. Anything else is refused with code 400. UPI `upi://` links are refused.

Client rules: show the full host name before opening; open in the system browser, never an in-app web view; do not
open or preview it automatically; do not show "paid" or an amount as fact. `note` is the sender's own text.

An allowlisted host does not prove who is being paid. Anyone can create a page on these services.
