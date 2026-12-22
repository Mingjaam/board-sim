// Paths and fixed settings shared by every server module.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN = process.platform === 'win32';
export const QEMU_DIR = path.join(ROOT, 'tools', 'qemu');
// Windows: the portable build in tools/qemu. Linux: Ubuntu's packages unpacked
// into tools/qroot (no root needed), with the firmware files kept in tools/qemu/share.
const QROOT = path.join(ROOT, 'tools', 'qroot', 'usr');
export const QEMU = WIN ? path.join(QEMU_DIR, 'qemu-system-aarch64.exe') : path.join(QROOT, 'bin', 'qemu-system-aarch64');
export const QEMU_IMG = WIN ? path.join(QEMU_DIR, 'qemu-img.exe') : path.join(QROOT, 'bin', 'qemu-img');
export const QEMU_ENV = WIN ? process.env : { ...process.env, LD_LIBRARY_PATH: path.join(QROOT, 'lib', 'x86_64-linux-gnu'), QEMU_MODULE_DIR: path.join(QROOT, 'lib', 'x86_64-linux-gnu', 'qemu') };
export const QEMU_DATA = WIN ? [] : ['-L', 'tools/qemu/share', '-L', 'tools/qroot/usr/share/qemu'];
export const PYTHON = WIN ? path.join(ROOT, '.venv', 'Scripts', 'python.exe') : path.join(ROOT, 'tools', 'env', 'bin', 'python');
export const UEFI_CODE = path.join(QEMU_DIR, 'share', 'edk2-aarch64-code.fd');
export const IMAGES = process.env.BOARDSIM_IMAGES || path.join(ROOT, 'images');      // base + golden OS images
export const VMS = process.env.BOARDSIM_VMS || path.join(ROOT, 'vms');            // per-SD-card disks, lab state
export const WEB = path.join(ROOT, 'web');
export const GUEST = path.join(ROOT, 'guest');        // files served to guests

export const HTTP_PORT = Number(process.env.BOARDSIM_PORT || 8088);
// The same site over TLS (self-signed): browsers only hand out the real webcam to https pages.
export const HTTPS_PORT = Number(process.env.BOARDSIM_TLS_PORT || 8443);
// Addresses to listen on. 127.0.0.1 is always needed (boards and local tools);
// add this machine's Tailscale address to use the lab from other devices.
export const BIND = [...new Set(['127.0.0.1', ...(process.env.BOARDSIM_BIND || '').split(',').map(s => s.trim()).filter(Boolean)])];
// Extra names this server may be addressed by (e.g. its Tailscale DNS name), as host:port.
export const EXTRA_HOSTS = (process.env.BOARDSIM_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean);
// 'relay': chat messages are handled by a chat agent on another PC (tools/chat-agent.mjs) that connects in with this token.
export const CHAT_MODE = process.env.BOARDSIM_CHAT || 'local';
export const CHAT_TOKEN = process.env.BOARDSIM_CHAT_TOKEN || '';
// Every VM slot gets a block of 10 loopback ports starting here.
export const PORT_BASE = 47000;
// Address guests use to reach this server through QEMU user networking.
export const HOST_FROM_GUEST = '10.0.2.2';
