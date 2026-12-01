import { createConnection, type Socket } from "node:net";

/**
 * A minimal X11 window manager for the browser's own display. Chrome raises and focuses a window whenever CDP clicks
 * in it or opens one, so a task could pull the keyboard away from a person typing in noVNC. Chrome leaves that
 * decision to a window manager when there is one: this one keeps the front window in front while a person is using
 * the display or a handoff is waiting. Otherwise windows come forward as they work, so the tasks can be watched.
 */
export interface Front {
  /** A handoff is waiting for the user. */
  held: boolean;
  readonly closed: boolean;
  /** Let one activation through: call right before Target.activateTarget. */
  allow(): void;
  close(): void;
}

/** A window the user just asked for by clicking, e.g. a login popup, may come to the front. */
const clickMs = 1500;
/** How long after the last key or click the display still counts as in use. */
const idleMs = 120_000;
const supported = ["_NET_SUPPORTED", "_NET_SUPPORTING_WM_CHECK", "_NET_ACTIVE_WINDOW", "_NET_WM_NAME", "_NET_WM_USER_TIME"];
const rootProperties = ["_NET_SUPPORTED", "_NET_SUPPORTING_WM_CHECK", "_NET_ACTIVE_WINDOW"];
const ATOM = 4, WINDOW = 33, TRANSIENT_FOR = 68;

export function holdFront(display: number, onLog?: (level: "warn", message: string) => void): Promise<Front | undefined> {
  return new Promise(resolve => {
    const socket: Socket = createConnection(`/tmp/.X11-unix/X${display}`);
    const fail = () => { socket.destroy(); resolve(undefined); };
    socket.on("error", fail);
    socket.setTimeout(3000, fail);
    let input = Buffer.alloc(0);
    let ready = false, root = 0, width = 0, height = 0, id = 0, sequence = 0, clickAt = 0, usedAt = 0, allowedAt = 0;
    const replies = new Map<number, (reply: Buffer | undefined) => void>();
    const atoms: Record<string, number> = {};
    /** Managed windows, front first. */
    let stack: number[] = [];
    const parents = new Map<number, number>();
    const front: Front = {
      held: false,
      get closed() { return socket.writableEnded || socket.destroyed; },
      allow() { allowedAt = Date.now(); },
      close() {
        // Left behind, these would make Chrome ask a window manager that is gone.
        for (const name of rootProperties) send(19, 0, words(root, atoms[name]!));
        socket.end();
      },
    };

    function send(opcode: number, data: number, body: Buffer = Buffer.alloc(0)): number {
      const padded = Buffer.concat([body, Buffer.alloc((4 - body.length % 4) % 4)]);
      const head = Buffer.alloc(4);
      head[0] = opcode; head[1] = data;
      head.writeUInt16LE(1 + padded.length / 4, 2);
      if (!socket.writableEnded && !socket.destroyed) socket.write(Buffer.concat([head, padded]));
      return sequence = (sequence + 1) & 0xffff;
    }
    const ask = (opcode: number, data: number, body?: Buffer) =>
      new Promise<Buffer | undefined>(done => replies.set(send(opcode, data, body), done));
    const words = (...values: number[]) => {
      const out = Buffer.alloc(values.length * 4);
      values.forEach((value, i) => out.writeUInt32LE(value >>> 0, i * 4));
      return out;
    };
    const setAtoms = (window: number, property: string, type: number, values: number[]) =>
      send(18, 0, words(window, atoms[property]!, type, 32, values.length, ...values));
    const restack = (window: number, above: boolean) => send(12, 0, words(window, 0x40, above ? 0 : 1));
    const focus = (window: number) => {
      send(42, 1, words(window, 0));
      setAtoms(root, "_NET_ACTIVE_WINDOW", WINDOW, [window]);
    };
    const idle = () => !front.held && Date.now() - usedAt > idleMs;

    function raise(window: number) {
      stack = [window, ...stack.filter(other => other !== window)];
      restack(window, true);
      for (const other of stack) if (parents.get(other) === window) restack(other, true);
      focus(window);
    }

    async function manage(window: number, map: boolean) {
      if (stack.includes(window)) { if (map) send(8, 0, words(window)); return; }
      stack.push(window);
      const reply = await ask(20, 0, words(window, TRANSIENT_FOR, WINDOW, 0, 1));
      const parent = reply && reply.readUInt32LE(16) ? reply.readUInt32LE(32) : 0;
      if (parent && stack.includes(parent)) parents.set(window, parent);
      // Report real mouse presses, then hand them on to the page (button any, modifiers any).
      send(28, 0, Buffer.concat([words(window), Buffer.from([4, 0, 0, 1]), words(0, 0), Buffer.from([0, 0, 0, 0x80])]));
      send(2, 0, words(window, 0x800, 0x400000 | 0x200000 | 0x20000));
      if (map && !parent) send(12, 0, words(window, 0x0f, 0, 0, width, height));
      const first = stack[0] === window || parent !== 0 && parent === stack[0] || map && (idle() || Date.now() - clickAt < clickMs);
      if (!first) restack(window, false);
      if (map) send(8, 0, words(window));
      if (first) raise(window);
    }

    function forget(window: number) {
      if (!stack.includes(window)) return;
      const wasFront = stack[0] === window;
      stack = stack.filter(other => other !== window);
      parents.delete(window);
      if (wasFront && stack[0]) raise(stack[0]);
    }

    /** Chrome asked to be in front, through us or (when it started before us) by taking the focus itself. */
    function activate(window: number) {
      const top = stack[0];
      if (!stack.includes(window) || window === top || top !== undefined && parents.get(window) === top) return;
      if (idle() || Date.now() - allowedAt < clickMs) { allowedAt = 0; raise(window); }
      else if (top !== undefined) focus(top);
    }

    function event(packet: Buffer) {
      switch (packet[0]! & 0x7f) {
        case 4: // ButtonPress, real input only
          clickAt = usedAt = allowedAt = Date.now();
          activate(packet.readUInt32LE(12));
          allowedAt = 0;
          send(35, 2, words(0));
          break;
        case 28: // Chrome stamps its window on real keys, not on CDP ones
          if (packet.readUInt32LE(8) === atoms._NET_WM_USER_TIME) usedAt = Date.now();
          break;
        case 9: activate(packet.readUInt32LE(4)); break;
        case 17: case 18: forget(packet.readUInt32LE(8)); break;
        case 20: void manage(packet.readUInt32LE(8), true); break;
        case 23: { // ConfigureRequest: size yes, stacking no
          const window = packet.readUInt32LE(8), mask = packet.readUInt16LE(26) & 0x1f;
          const values = [packet.readInt16LE(16), packet.readInt16LE(18), packet.readUInt16LE(20), packet.readUInt16LE(22), packet.readUInt16LE(24)];
          if (mask) send(12, 0, words(window, mask, ...values.filter((_, i) => mask & 1 << i)));
          break;
        }
        case 33:
          if (packet.readUInt32LE(8) === atoms._NET_ACTIVE_WINDOW) activate(packet.readUInt32LE(4));
      }
    }

    async function start() {
      for (const name of [...supported, "UTF8_STRING"]) {
        const reply = await ask(16, 0, Buffer.concat([Buffer.from([name.length, 0, 0, 0]), Buffer.from(name)]));
        if (!reply) return fail();
        atoms[name] = reply.readUInt32LE(8);
      }
      // Only one client may redirect; the reply after it tells whether that was us.
      send(2, 0, words(root, 0x800, 0x100000 | 0x80000));
      const redirect = sequence;
      const refused = new Promise<boolean>(done => replies.set(redirect, () => done(true)));
      const tree = await ask(15, 0, words(root));
      if (!tree || await Promise.race([refused, Promise.resolve(false)])) {
        onLog?.("warn", "这个显示已有窗口管理器，窗口前后顺序由它决定。");
        return fail();
      }
      replies.delete(redirect);
      const check = id;
      send(1, 0, words(check, root, 0xffffffff, 1 | 1 << 16, 2 << 16, 0, 0)); // 1×1 off-screen, InputOnly
      setAtoms(check, "_NET_SUPPORTING_WM_CHECK", WINDOW, [check]);
      setAtoms(root, "_NET_SUPPORTING_WM_CHECK", WINDOW, [check]);
      const label = Buffer.from("pa-browser");
      send(18, 0, Buffer.concat([words(check, atoms._NET_WM_NAME!, atoms.UTF8_STRING!, 8, label.length), label]));
      setAtoms(root, "_NET_SUPPORTED", ATOM, supported.map(name => atoms[name]!));
      const windows = Array.from({ length: tree.readUInt16LE(16) }, (_, i) => tree.readUInt32LE(32 + i * 4)).reverse();
      for (const window of windows) {
        const attributes = await ask(3, 0, words(window));
        if (attributes && attributes[26] === 2 && !attributes[27]) await manage(window, false);
      }
      socket.setTimeout(0);
      socket.unref();
      resolve(front);
    }

    socket.on("connect", () => {
      const hello = Buffer.alloc(12);
      hello[0] = 0x6c;
      hello.writeUInt16LE(11, 2);
      socket.write(hello);
    });
    socket.on("close", () => {
      for (const done of replies.values()) done(undefined);
      replies.clear();
      resolve(undefined);
    });
    socket.on("data", (chunk: Buffer) => {
      input = Buffer.concat([input, chunk]);
      if (!ready) {
        if (input.length < 8) return;
        const size = 8 + input.readUInt16LE(6) * 4;
        if (input.length < size) return;
        if (input[0] !== 1) return fail();
        const vendor = input.readUInt16LE(24), screen = 40 + vendor + (4 - vendor % 4) % 4 + input[29]! * 8;
        id = input.readUInt32LE(12) | 1;
        root = input.readUInt32LE(screen);
        width = input.readUInt16LE(screen + 20);
        height = input.readUInt16LE(screen + 22);
        input = input.subarray(size);
        ready = true;
        void start();
      }
      while (input.length >= 32) {
        const size = input[0] === 1 || (input[0]! & 0x7f) === 35 ? 32 + input.readUInt32LE(4) * 4 : 32;
        if (input.length < size) return;
        const packet = input.subarray(0, size);
        input = input.subarray(size);
        if (packet[0]! > 1) { event(packet); continue; }
        const done = replies.get(packet.readUInt16LE(2));
        replies.delete(packet.readUInt16LE(2));
        done?.(packet[0] === 1 ? packet : undefined);
      }
    });
  });
}
