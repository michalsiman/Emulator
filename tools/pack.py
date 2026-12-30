#!/usr/bin/env python3
"""Packs a build of Open UV-5R Mini for the emulator: firmware.bin and a small JSON with the addresses of the functions
the emulator replaces (from the build's symbols).

    python3 tools/pack.py --build ../Open-UV5R-Mini/build/fw --nm <pi32v2-llvm>/bin/llvm-nm --name v1.0.26 --commit SHA -o web/fw
"""
import argparse
import json
import os
import re
import shutil
import subprocess

CORE = {'SYSTEM_DelayMs': 'delay', 'SYSTEM_DelayUs': 'delay', 'delay': 'delay', 'delay_us': 'delay', 'udelay': 'delay',
        'EXTFLASH_Read': 'core:EXTFLASH_Read', 'UPDATE_Mode': 'core:UPDATE_Mode'}
FLASH = ('FLASH_Read', 'FLASH_Erase4K', 'FLASH_Program', 'FLASH_DropCache')
SYSTEM = ('SYSTEM_DelayMs', 'SYSTEM_DelayUs', 'SYSTEM_Ms', 'SYSTEM_WaitUntil', 'EXTFLASH_Init', 'EXTFLASH_ReadId', 'EXTFLASH_Read',
          'EXTFLASH_Erase4K', 'EXTFLASH_Program', 'EXTFLASH_ReadStatus', 'UART_Receive', 'UART_Send', 'UART_SendStart',
          'UART_PauseRx', 'KEYBOARD_Poll', 'BT_LeAdvStart', 'BT_LeAdvStop', 'BK4819_ReadRegister', 'BK4819_WriteRegister', '_start')
# Bluetooth has nothing behind it: it goes on and off, finds nobody and nobody finds it.
BT = {'BT_Init': 'bt init', 'BT_Raw': 'bt raw', 'BTLE_IsOn': 'bt is on', 'BT_LeScanStart': 'return 1', 'BT_LeScanStop': 'return 0',
      'BT_LePoll': 'return 0', 'BTLE_Tick': 'return 0'}
# As boot_chain.py --calib: a made-up calibration, so that the firmware transmits. No radio's data is here.
CALIB = {'CALIB_Present': 'return 1', 'CALIB_PaBias': 'pa bias', 'CALIB_PaGain': 'pa gain',
         'CALIB_Byte': 'calib byte'}
SOUND = {n: n for n in ('FMRX_Beep', 'FMRX_Tone2', 'FMRX_BeepCancel')}
TIME = {'SYSTEM_Raw': 'raw clock'}
# The converter on the receive-audio wire: its samples come from the page (core/board.c).
WIRE = {n: n for n in ('WIRE_Start', 'WIRE_StartRx', 'WIRE_Stop', 'WIRE_On', 'WIRE_OnInternal', 'WIRE_Count', 'WIRE_Filled')}
WIRE['FMRX_BeepPrepare'] = 'return 1'           # the DAC for the key beeps is open, as in a radio: core/board.c has the sound from it
VOICE = {n: n for n in ('FMRX_PcmStart', 'FMRX_PcmPut', 'FMRX_PcmQueued', 'FMRX_PcmStop')}


def symbols(nm, elf):
    out = subprocess.run([nm, elf], capture_output=True, text=True, check=True).stdout
    return {p[2]: int(p[0], 16) for p in map(str.split, out.splitlines()) if len(p) == 3}


def pack(nm, build, name='', commit='', lang=''):
    core, system = symbols(nm, os.path.join(build, 'core', 'core.elf')), symbols(nm, os.path.join(build, 'firmware.elf'))
    hooks = [[core[n], h, 0] for n, h in CORE.items() if n in core]
    hooks += [[core[n], n, 0] for n in FLASH if n in core] + [[system[n], n, 1] for n in FLASH if n in system]
    hooks += [[system[n], n, 1] for n in SYSTEM if n in system]
    hooks += [[system[n], 'delay', 1] for n in ('delay', 'delay_us', 'udelay') if n in system]      # JieLi's libraries' own
    missing = [n for n in SYSTEM if n not in system and n != 'UART_PauseRx']
    if missing:
        raise SystemExit('not in this build: ' + ', '.join(missing))
    extra = [[system[n], h, 1] for n, h in {**BT, **CALIB, **TIME, **SOUND, **WIRE, **VOICE}.items() if n in system]
    fast = {'wireclock': 160000} if 'APP_WireStart' in system else {}     # 160 MHz while an app reads the wire
    if 'gWireFound' in system:
        fast['wirechoice'] = [system['gRxAudio'], system['gWireFound']]
    return {'name': name, 'commit': commit, **({'lang': lang} if lang else {}), **fast, 'hooks': hooks, 'page': extra,
            'ramfuncEnd': [core['__ramfunc_end'], system['__ramfunc_end']]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--build', required=True)
    ap.add_argument('--nm', required=True)
    ap.add_argument('--name', default='', help='what git describe --tags says: the page shows v1.0.26-56-g66aade5 as v1.0.26+56')
    ap.add_argument('--commit', default='')
    ap.add_argument('--lang', default='', help='the language of the display, when it is not English')
    ap.add_argument('-o', required=True)
    a = ap.parse_args()
    os.makedirs(a.o, exist_ok=True)
    p = pack(a.nm, a.build, re.sub(r'-(\d+)-g[0-9a-f]+$', r'+\1', a.name), a.commit, a.lang)
    json.dump(p, open(os.path.join(a.o, 'firmware.json'), 'w'), indent=0)
    shutil.copy(os.path.join(a.build, 'firmware.bin'), os.path.join(a.o, 'firmware.bin'))
    print('%d functions replaced' % (len(p['hooks']) + len(p['page'])))


if __name__ == '__main__':
    main()
