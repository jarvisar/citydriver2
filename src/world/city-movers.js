import * as THREE from 'three';
import { cityPlaces } from '../city-exploration.js';
import { TALL_LANDMARKS } from './tall-landmarks.js';
import { stableShadowDepth } from './shadow-depth.js';

// The tall landmarks' moving parts: a windmill's sails, say. Each is drawn
// here, the same at every distance, and left out of the blocks and the far
// city, so none is ever seen both turning and still. Where it is follows
// from the game's clock alone, so it stops when the clock does. Parts of one
// model share a draw, and cast shadows and take soft shading only while one
// of them is within NEAR of the camera.
const NEAR = 260;
export class Movers {
  constructor(scene, materials) {
    const models = new Map();
    for (const place of cityPlaces()) for (const part of TALL_LANDMARKS[place.type]?.movers?.(place) ?? []) {
      if (!models.has(part.geometry)) models.set(part.geometry, []);
      models.get(part.geometry).push(part);
    }
    this.group = new THREE.Group(); this.group.name = 'citydriver-movers';
    this.pose = new THREE.Object3D(); this.eye = new THREE.Vector3();
    this.sets = [...models].map(([geometry, parts]) => {
      const mesh = new THREE.InstancedMesh(geometry, materials.props, parts.length);
      mesh.name = 'citydriver-mover'; mesh.receiveShadow = true;
      // (white instance colors: see the harbor boats' detail)
      parts.forEach((_, i) => mesh.setColorAt(i, new THREE.Color('#ffffff')));
      stableShadowDepth(mesh); this.group.add(mesh);
      return { mesh, parts };
    });
    scene.add(this.group);
    // (wherever its parts get to: a ball comes down six meters)
    const reach = this.sets.map(() => new THREE.Sphere());
    for (let time = 0; time < 90; time += 3) {
      this.update(time);
      this.sets.forEach(({ mesh }, i) => { mesh.computeBoundingSphere(); reach[i].union(mesh.boundingSphere); });
    }
    this.sets.forEach(({ mesh }, i) => { mesh.boundingSphere.copy(reach[i]); mesh.boundingSphere.radius += 1; });
    this.update(0);
  }
  // A part is { geometry, x, y, z, yaw, move(pose, time) }: where its middle
  // is in the world, and how it turns or slides from there
  update(time, camera = null) {
    if (camera) camera.getWorldPosition(this.eye);
    for (const { mesh, parts } of this.sets) {
      let near = !camera || camera.isOrthographicCamera === true;
      parts.forEach((part, i) => {
        const { pose } = this;
        pose.position.set(part.x, part.y, part.z); pose.rotation.set(0, part.yaw, 0); pose.scale.setScalar(1);
        part.move(pose, time);
        pose.updateMatrix(); mesh.setMatrixAt(i, pose.matrix);
        near ||= Math.hypot(part.x - this.eye.x, part.z - this.eye.z) < NEAR;
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = near; mesh.userData.ambientOcclusion = near;
    }
  }
  dispose() { this.group.removeFromParent(); for (const { mesh } of this.sets) mesh.dispose(); }
}
