# Third-party work

| What | Where | Licence |
| --- | --- | --- |
| [Open UV-5R Mini](https://github.com/MegaTheLEGEND/Open-UV5R-Mini), commit 3be686e: the firmware image, and the model of the board that `core/board.c` follows (`emu/boot_chain.py`, `emu/uv5r_emu.py`) | `web/fw/`, `core/board.c` | [LICENSE.md](LICENSE.md) |
| [pi32v2-isa](https://github.com/jvitkauskas/pi32v2-isa) by Julius Vitkauskas: the instruction table and the models of what each instruction does | `core/isa_gen.h`, `core/cpu.c` | MIT-0, [LICENSES/MIT-0.txt](LICENSES/MIT-0.txt) |
| [UV-5R-Mini-Apps](https://github.com/MegaTheLEGEND/UV-5R-Mini-Apps) by MegaTheLEGEND and contributors, commit 5582615, and the fork [michalsiman/UV-5R-Mini-Apps](https://github.com/michalsiman/UV-5R-Mini-Apps), commit ead6fa1: the built mini apps, of each the newer version. Each app's author is in `web/apps/index.json` | `web/apps/` | the same as [LICENSE.md](LICENSE.md), with credit to UV-5R-Mini-Apps |
| The app builder and the headers of [Open UV-5R Mini](https://github.com/MegaTheLEGEND/Open-UV5R-Mini), commit 3be686e, unchanged | `web/make/` | [LICENSE.md](LICENSE.md) |
| [pi32v2-llvm](https://github.com/jvitkauskas/pi32v2-llvm) as WebAssembly, with its headers and builtins. Not in this repository: the browser loads it from the page of Open UV-5R Mini when an app is built from source | loaded by `web/sources.js` | Apache-2.0 with LLVM Exceptions, [LICENSES/LLVM.txt](LICENSES/LLVM.txt) |
| How the frames of P25, NXDN and DMR are put together, adapted from the tests of [Open UV-5R Mini](https://github.com/MegaTheLEGEND/Open-UV5R-Mini) (`p25_host.py`, `nxdn_host.py`, `dmr_host.py`) | `tools/digital.py` | [LICENSE.md](LICENSE.md) |
| JieLi's libraries from [fw-AC63_BT_SDK](https://github.com/Jieli-Tech/fw-AC63_BT_SDK), linked into the firmware image for FM and Bluetooth, unchanged. They are closed binaries | `web/fw/firmware.bin` | Apache-2.0, [LICENSES/JieLi-Apache-2.0.txt](LICENSES/JieLi-Apache-2.0.txt) |
| compiler-rt builtins of [pi32v2-llvm](https://github.com/jvitkauskas/pi32v2-llvm), in the firmware image | `web/fw/firmware.bin` | Apache-2.0 with LLVM Exceptions, [LICENSES/LLVM.txt](LICENSES/LLVM.txt) |
