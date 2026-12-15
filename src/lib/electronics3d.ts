import * as THREE from 'three';
import type { ComponentKind } from './model';

function box(
  w: number,
  d: number,
  h: number,
  color: number,
  metalness = 0.15,
  roughness = 0.65,
  opacity = 1,
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    metalness,
    roughness,
    transparent: opacity < 1,
    opacity,
  });
  return new THREE.Mesh(new THREE.BoxGeometry(w, d, h), mat);
}

function cyl(
  rt: number,
  rb: number,
  h: number,
  color: number,
  segs = 16,
  metalness = 0.35,
  roughness = 0.45,
  opacity = 1,
): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({
    color,
    metalness,
    roughness,
    transparent: opacity < 1,
    opacity,
  });
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, segs), mat);
  // Align cylinder axis from Y-up to Z-up
  mesh.rotation.x = Math.PI / 2;
  return mesh;
}

export function buildComponentMesh(kind: ComponentKind): THREE.Group {
  const g = new THREE.Group();
  g.name = `comp-3d-${kind}`;

  if (kind === 'arduino_uno') {
    // PCB (68.6 x 53.4 x 1.6 mm)
    const pcb = box(68.6, 53.4, 1.6, 0x0b5d69, 0.1, 0.55);
    pcb.position.set(0, 0, -2.5);
    g.add(pcb);

    // USB-B metallic port
    const usb = box(16, 12, 10.5, 0xc9d1d9, 0.85, 0.25);
    usb.position.set(-28.5, 11.5, 3.5);
    g.add(usb);

    // DC barrel jack
    const jack = box(13.5, 9, 10.5, 0x1a1d22, 0.1, 0.6);
    jack.position.set(-28, -16.5, 3.5);
    g.add(jack);

    // ATmega328P DIP IC + socket
    const ic = box(35, 8.5, 3.8, 0x181b20, 0.08, 0.5);
    ic.position.set(6, -5, 0.2);
    g.add(ic);

    // 16 MHz crystal
    const xtal = box(10.5, 4.2, 3.2, 0xd0d7de, 0.85, 0.22);
    xtal.position.set(-10, 2, -0.2);
    g.add(xtal);

    // Reset button
    const rstBase = box(6, 6, 2.2, 0xcbd2d9, 0.4, 0.4);
    rstBase.position.set(-25, 22, -0.6);
    g.add(rstBase);
    const rstCap = cyl(1.6, 1.6, 2.2, 0xd85614, 12, 0.1, 0.5);
    rstCap.position.set(-25, 22, 1.0);
    g.add(rstCap);

    // Pin headers (top digital & bottom analog/power)
    const topHdr = box(46, 2.8, 8.4, 0x1c2026, 0.08, 0.65);
    topHdr.position.set(8, 24.5, 2.4);
    g.add(topHdr);

    const botHdr = box(38, 2.8, 8.4, 0x1c2026, 0.08, 0.65);
    botHdr.position.set(11, -24.5, 2.4);
    g.add(botHdr);

    // ICSP 2x3 pins
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 3; iy++) {
        const p = cyl(0.35, 0.35, 6, 0xd4af37, 8, 0.85, 0.25);
        p.position.set(29 + ix * 2.54, -2.54 + iy * 2.54, 1.2);
        g.add(p);
      }
    }
    return g;
  }

  if (kind === 'servo_mg996') {
    // Main body (40.7 x 19.7 x 37)
    const body = box(40.7, 19.7, 36.5, 0x1e2329, 0.15, 0.55);
    body.position.set(0, 0, -2);
    g.add(body);

    // Mounting ears
    const ears = box(54.5, 19.7, 2.6, 0x262c34, 0.15, 0.55);
    ears.position.set(0, 0, 7.5);
    g.add(ears);

    // Top gear cap
    const cap = box(39.5, 18.8, 5, 0x2c333c, 0.2, 0.5);
    cap.position.set(0, 0, 17);
    g.add(cap);

    // Output boss + brass spline
    const boss = cyl(6.2, 6.2, 3.5, 0x2c333c, 20, 0.2, 0.5);
    boss.position.set(10.2, 0, 20.5);
    g.add(boss);

    const spline = cyl(2.9, 2.9, 4.5, 0xc89b3c, 16, 0.8, 0.28);
    spline.position.set(10.2, 0, 23);
    g.add(spline);

    // Aluminum/white servo horn
    const horn = box(22, 6.5, 2.4, 0xdde2e7, 0.4, 0.4);
    horn.position.set(4, 0, 25);
    g.add(horn);

    // Accent label band
    const label = box(28, 20.1, 10, 0xc94a06, 0.05, 0.7);
    label.position.set(0, 0, -2);
    g.add(label);

    return g;
  }

  if (kind === 'servo_mg90') {
    // Translucent dark-blue micro servo body (22.2 x 11.8 x 24)
    const body = box(22.2, 11.8, 22.5, 0x1e5c96, 0.1, 0.45, 0.88);
    body.position.set(0, 0, -2);
    g.add(body);

    // Mounting tabs
    const tabs = box(32, 11.8, 2, 0x1e5c96, 0.1, 0.45, 0.88);
    tabs.position.set(0, 0, 4.5);
    g.add(tabs);

    // Gear housing
    const gearBox = cyl(5.6, 5.6, 5, 0x194d7e, 18, 0.1, 0.45, 0.9);
    gearBox.position.set(5.2, 0, 11);
    g.add(gearBox);

    // White micro horn
    const horn = box(14, 4.2, 2, 0xf2f4f7, 0.05, 0.5);
    horn.position.set(1.5, 0, 14.5);
    g.add(horn);

    return g;
  }

  if (kind === 'power_5v') {
    // Regulated 5-6V DC-DC / PSU module (50 x 32 x 22)
    const caseBase = box(50, 32, 16, 0x262c34, 0.45, 0.45);
    caseBase.position.set(0, 0, -2);
    g.add(caseBase);

    // Aluminum heatsink fins on top
    for (let i = -3; i <= 3; i++) {
      const fin = box(2.2, 26, 5.5, 0xa8b3be, 0.75, 0.3);
      fin.position.set(i * 4.5, 0, 8.5);
      g.add(fin);
    }

    // Green screw terminals (IN / OUT)
    const termIn = box(6, 14, 8, 0x2f855a, 0.1, 0.6);
    termIn.position.set(-21, 0, 8);
    g.add(termIn);

    const termOut = box(6, 14, 8, 0x2f855a, 0.1, 0.6);
    termOut.position.set(21, 0, 8);
    g.add(termOut);

    // Power LED
    const led = cyl(1.4, 1.4, 2, 0x22c55e, 10, 0.1, 0.3);
    led.position.set(14, -11, 6.8);
    g.add(led);

    return g;
  }

  if (kind === 'fuse') {
    // Glass tube fuse with metallic end caps (20 x 10 x 10)
    const glass = cyl(3.4, 3.4, 12, 0xdbeafe, 16, 0.1, 0.15, 0.45);
    glass.rotation.z = Math.PI / 2;
    g.add(glass);

    const filament = cyl(0.35, 0.35, 11, 0xe8590c, 8, 0.8, 0.3);
    filament.rotation.z = Math.PI / 2;
    g.add(filament);

    for (const sx of [-1, 1]) {
      const cap = cyl(3.8, 3.8, 4.2, 0xcbd5e1, 16, 0.85, 0.22);
      cap.rotation.z = Math.PI / 2;
      cap.position.set(sx * 7.8, 0, 0);
      g.add(cap);
    }
    return g;
  }

  if (kind === 'switch') {
    // Rocker switch (20 x 10 x 10)
    const housing = box(18, 10, 8, 0x1a1d22, 0.1, 0.6);
    housing.position.set(0, 0, -1);
    g.add(housing);

    const bezel = box(20.5, 12, 1.8, 0x272c33, 0.1, 0.55);
    bezel.position.set(0, 0, 3.2);
    g.add(bezel);

    // Tilted rocker actuator
    const rocker = box(13, 7.2, 4, 0xd85614, 0.1, 0.45);
    rocker.position.set(0, 0, 5);
    rocker.rotation.y = 0.22;
    g.add(rocker);

    // Spade lugs underneath
    for (const sx of [-5.5, 5.5]) {
      const lug = box(1.2, 4.5, 4.5, 0xd4af37, 0.85, 0.25);
      lug.position.set(sx, 0, -6.5);
      g.add(lug);
    }
    return g;
  }

  // sensor_pot (20 x 20 x 12)
  const potBase = box(17, 17, 6, 0x1f6f5b, 0.1, 0.55);
  potBase.position.set(0, 0, -2);
  g.add(potBase);

  const collar = cyl(4.2, 4.2, 3.2, 0xcbd5e1, 16, 0.8, 0.28);
  collar.position.set(0, 0, 2.5);
  g.add(collar);

  const shaft = cyl(3.0, 3.0, 8, 0x94a3b8, 16, 0.75, 0.35);
  shaft.position.set(0, 0, 7.5);
  g.add(shaft);

  for (const sx of [-5, 0, 5]) {
    const leg = box(1.2, 1.2, 5, 0xd4af37, 0.85, 0.25);
    leg.position.set(sx, -8, -5.5);
    g.add(leg);
  }
  return g;
}
