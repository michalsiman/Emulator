# make             the emulator's core as WebAssembly (needs clang and wasm-ld)
# make firmware    Open UV-5R Mini built in each language of its display and packed into web/fw (needs OPEN and TOOLCHAIN)
#                  and what the page builds apps from source with into web/make
# make apps        the mini apps built into web/apps (needs APPS, one folder or several with commas, OPEN and TOOLCHAIN)
# make fork        another firmware with its apps into web/<KIND>: KIND=sq3a, bandit, hacked, ditos or simple (needs FORK, APPS, OPEN and TOOLCHAIN)
# make check       the tests that need no radio firmware; make check-boot: the one that does
# make serve       the page on http://localhost:8080
ISA       ?= ../pi32v2-isa
APPS      ?= ../UV-5R-Mini-Apps
KIND      ?= sq3a
RUSTC     ?= rustc
FORK      ?= ../$(KIND)
OPEN      ?= ../Open-UV5R-Mini
TOOLCHAIN ?= ../pi32v2-llvm/bin
CLANG     ?= clang
SRC = core/cpu.c core/board.c
HDR = core/cpu.h core/isa_gen.h core/wasm/string.h core/wasm/math.h

all: web/emu.wasm

web/emu.wasm: $(SRC) $(HDR) Makefile
	$(CLANG) --target=wasm32 -O2 -mbulk-memory -ffreestanding -fvisibility=hidden -nostdlib -Icore/wasm -Icore \
		-Wl,--no-entry -Wl,--export-dynamic -Wl,-z,stack-size=65536 -Wl,--strip-all $(SRC) -o $@

firmware:
	python3 tools/firmware.py --open $(OPEN) --toolchain $(TOOLCHAIN)
	node tools/builder.mjs --open $(OPEN)

apps:
	node tools/apps.mjs --apps $(APPS) --open $(OPEN) --llvm $(TOOLCHAIN)/..

fork:
	python3 tools/fork.py --kind $(KIND) --fork $(FORK) --open $(OPEN) --apps $(APPS) --llvm $(TOOLCHAIN)/.. --rustc $(RUSTC)

check:
	python3 tools/gen_isa.py --isa $(ISA) --check
	python3 tests/insn_test.py --isa $(ISA) --n 12

check-boot:
	python3 tests/boot_test.py --isa $(ISA) --open $(OPEN) --nm $(TOOLCHAIN)/llvm-nm --looks 60 --keys 5:8,40:6

serve: web/emu.wasm
	python3 -m http.server -d web 8080

.PHONY: all firmware apps fork check check-boot serve
