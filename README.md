# HexColony Deluxe

A rebuild of [HexColony](https://github.com/androidbill/hexcolony): settle, trade and build
on a painted island, against the computer or with friends on their own phones.

> An independent hobby project inspired by the classic island-trading board game. Not
> affiliated with or endorsed by the rights holders of that game.

## Running it

No build step. It is plain ES modules served as static files.

```bash
npm start        # http://localhost:5208
npm test         # rules, bots, trading, tutorial and events
```

## What is in here

| file | what it is |
|------|------------|
| `public/rules.js`, `board.js`, `bot.js` | The rules engine, island geometry and opponents, carried over from the original. |
| `public/js/scene.js` | The standard board on a 2D canvas: sea, tiles, pieces, dice, tap handling. |
| `public/js/scene3d.js` | The 3D board, offering the same methods as the standard one. |
| `public/js/models.js` | Every 3D model, built from primitives. No model files. |
| `public/vendor/three/` | three.js r170 (MIT). |
| `public/js/session.js` | A game against bots on this device, or a Firestore room. |
| `public/js/main.js`, `ui.js` | Menus and the game screen. |

## Online rooms

Rooms use the same Firebase project as the original, under ids beginning `DX-`, which the
original app never reads. No rules change is needed. As in the original, a room holds every
hand, so hidden cards rest on the honour system.

## Not carried over from the original

Discord Activity, table chat, emoji reactions, replay and points graph, profile backup and
restore codes, unlockable dice and piece styles, solo challenges, the map picker, the choice
of discard limit and the in-app update banner.

## Releasing

Bump `APP_VERSION` in `public/version.js` and the two `?v=` pins in `public/index.html`; a
test checks that they agree. The Pages workflow publishes `public/`. It runs only when started by hand.

## Reasons to come back

Daily island with streaks, a nine-chapter campaign with three stars each, named rivals,
quick games, unlockable dice, trims, islands and robbers, reactions and quick chat,
end-of-game awards with a replay, and a running score against each friend.
Rival, reward and chapter data is all in `public/js/content.js`; the screens for them
are in `public/js/features.js`.
