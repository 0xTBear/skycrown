# Skycrown

**[▶ Play it now](https://0xtbear.github.io/skycrown/)** – free, in your browser, nothing to install.

![Skycrown](site/share.jpg)

A real-time 3D card battler: you against the computer, three minutes, two lanes, one crown to take.

- **Build a deck** of 8 cards from 16 troops, buildings and spells
- **Drag a card** (or tap it, then tap the field) to spend elixir and send it into battle
- **Break the enemy towers** – the side with more crowns wins, and felling the king ends the match at once
- **Four difficulty levels**: Rookie, Challenger, Champion and Legend. The computer plays by the same rules as you

Works on phones, tablets and computers with a recent browser. A computer gives you the best picture.

## Run it yourself

You need Node.js 20 or newer.

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

`npm test` runs the tests of the battle rules.

| Folder | What is in it |
|---|---|
| `src/sim` | Battle rules, card data and the computer opponent |
| `src/gfx` | 3D scene, characters, effects (three.js) |
| `src/ui` | Menus, deck builder and battle display |
| `src/audio` | Music and sound, made in code while you play |
| `models` | The 3D characters and towers |
| `site` | The finished game – this folder is what the web page serves |

## License and credits

[MIT](LICENSE).

Built with [three.js](https://threejs.org) (MIT) and [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT). Fonts: Cinzel, Nunito and Lilita One (SIL Open Font License).
