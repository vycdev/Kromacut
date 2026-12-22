import * as THREE from 'three';

const MAP_SIZE = 4096;

/**
 * Lets `light`, which shines along `-direction`, cast shadows over exactly the space of `model`, so
 * that even one layer throws a sharp one. The map is drawn once; set `shadow.needsUpdate` when the
 * model changes.
 */
export function castModelShadows(
    light: THREE.DirectionalLight,
    direction: THREE.Vector3,
    model: THREE.Box3,
    maxMapSize: number
): void {
    const { center, radius } = model.getBoundingSphere(new THREE.Sphere());
    const { shadow } = light;
    light.target.position.copy(center);
    light.target.updateMatrixWorld();
    light.position.copy(center).addScaledVector(direction, radius * 2);
    light.updateMatrixWorld();

    // The same view the shadow map gets: from the light toward its target.
    const camera = shadow.camera;
    camera.position.copy(light.position);
    camera.lookAt(center);
    camera.updateMatrixWorld();
    const seen = model.clone().applyMatrix4(camera.matrixWorldInverse);
    camera.left = seen.min.x;
    camera.right = seen.max.x;
    camera.bottom = seen.min.y;
    camera.top = seen.max.y;
    camera.near = radius * 0.5;
    camera.far = radius * 3.5;
    camera.updateProjectionMatrix();

    const size = Math.min(MAP_SIZE, maxMapSize);
    shadow.mapSize.set(size, size);
    // Two dots of the map, so that lit faces do not shade themselves.
    shadow.normalBias = (2 * Math.max(seen.max.x - seen.min.x, seen.max.y - seen.min.y)) / size;
    shadow.autoUpdate = false;
    shadow.needsUpdate = true;
    light.castShadow = true;
}

/**
 * Prepares the model's parts, including ones built since the last call. They carry no normals,
 * because their flat faces are lit without any, but looking up a shadow needs one: all point up.
 */
export function shadeModel(model: THREE.Object3D): void {
    model.traverse((part) => {
        if (!(part instanceof THREE.Mesh)) return;
        part.castShadow = true;
        part.receiveShadow = true;
        for (const material of [part.material].flat())
            Object.assign(material, { defaultAttributeValues: { normal: [0, 0, 1] } });
    });
}
