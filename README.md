# makefun-png-squeeze-01

[![make.fun · png-squeeze-01-run-20261127](https://make.fun/badge/png-squeeze-01-run-20261127.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![rank](https://make.fun/badge/png-squeeze-01-run-20261127/alicia-keriting/makefun-png-squeeze-01/rank.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![reward](https://make.fun/badge/png-squeeze-01-run-20261127/alicia-keriting/makefun-png-squeeze-01/reward.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)

I built this for make.fun's "Squeeze screenshots into the smallest PNG" bounty. The job is to take a 1280 by 720 screenshot that arrives as a stored, uncompressed PNG and write the same picture back losslessly in as few bytes as I can.

The program decodes the pixels once, then writes a few honest encodings of the same image and keeps the smallest: four-channel RGBA, plain RGB when nothing is transparent, grey when every pixel is grey, and an eight-bit palette when the screen uses 256 colours or fewer. For each one it filters the rows, deflates hard, and compares the results. Every pixel comes back exactly, the fully transparent ones included.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

It reads every `<id>/image.png` under the input directory and writes the squeezed `<id>/image.png` under the output directory. Node 22, no dependencies.
