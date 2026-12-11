# Tinpan Soda Co. (demo)

A fictional craft-soda shop built as a frontend and backend demo. Tinpan is a made-up brand: nothing is sold or shipped.

- `npm start`: serves the site and API at http://localhost:4321 (Node 18 or later; the server itself has no dependencies)
- `npm install`: only needed to update [Motion](https://motion.dev) (MIT), the animation library; it copies its browser build to `public/vendor/motion.js`
- `npm test`: checks pricing and the API

API: `GET /api/flavours`, `POST /api/quote`, `POST /api/orders`, `GET /api/orders/:id`, `POST /api/newsletter`.
Data is stored in `data/db.json`. Fonts are under OFL 1.1 (see `public/fonts/LICENSE.txt`).
