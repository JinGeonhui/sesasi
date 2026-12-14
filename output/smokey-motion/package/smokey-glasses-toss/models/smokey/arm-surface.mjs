// A continuous UV cage. Limb coordinates separate length from width, so a
// shorter hand does not also become a thinner hand. The two draw passes share
// vertices; splitting the index lists never creates a cut in the painting.
const EPSILON = 1e-8;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const smooth = value => { const p = clamp(value, 0, 1); return p * p * (3 - 2 * p); };
const point = value => Array.isArray(value) ? { x: value[0], y: value[1] } : { x: value.x, y: value.y };
const names = ['shoulder', 'elbow', 'wrist', 'pinch'];
const readPose = pose => names.map(name => point(pose[name]));
const frame = (a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  if (!(length > EPSILON)) throw new Error('An arm surface segment must have nonzero length.');
  return { x: a.x, y: a.y, ux: dx / length, uy: dy / length, length };
};
const makeFrames = pose => pose.slice(0, -1).map((a, i) => frame(a, pose[i + 1]));
const signedArea = (vertices, a, b, c) => {
  const ax = vertices[a * 2], ay = vertices[a * 2 + 1];
  return ((vertices[b * 2] - ax) * (vertices[c * 2 + 1] - ay)
    - (vertices[b * 2 + 1] - ay) * (vertices[c * 2] - ax)) * .5;
};

/**
 * Source points use texture coordinates with negative Y: [pixelX, -pixelY].
 * Target points use the model's world coordinates. All four points are required.
 * `thicknessScale` optionally overrides perpendicular scale (number or 3 values).
 * Hand width otherwise follows the forearm, independently of hand length.
 * `jointRadius` is the source-pixel blend width, or {elbow, wrist}.
 * The cage is an identity when target and source landmarks are identical.
 */
export function createArmSurface({
  width, height, source, columns = 64, rows = 48,
  jointRadius, thicknessScale, areaIterations = 32, alpha,
} = {}) {
  if (!(width > 0 && height > 0)) throw new Error('An arm surface requires positive image dimensions.');
  columns = Math.max(4, Math.round(columns)); rows = Math.max(4, Math.round(rows));
  const sourcePose = readPose(source), sourceFrames = makeFrames(sourcePose);
  const elbowRadius = typeof jointRadius === 'number' ? jointRadius
    : jointRadius?.elbow ?? sourceFrames[1].length * .075;
  const wristRadius = typeof jointRadius === 'number' ? jointRadius
    : jointRadius?.wrist ?? sourceFrames[1].length * .09;
  const count = (columns + 1) * (rows + 1);
  const vertices = new Float32Array(count * 2), sourceVertices = new Float32Array(count * 2);
  const uvs = new Float32Array(count * 2), partitions = [[], []], triangles = [];
  const coordinates = [], weights = [], mobility = new Float32Array(count);
  const expectedScale = new Float32Array(count);
  const outwardUpper = { x: -sourceFrames[0].ux, y: -sourceFrames[0].uy };
  const outwardFore = { x: sourceFrames[1].ux, y: sourceFrames[1].uy };
  const splitLength = Math.hypot(outwardFore.x - outwardUpper.x, outwardFore.y - outwardUpper.y);
  const split = splitLength > EPSILON
    ? { x: (outwardFore.x - outwardUpper.x) / splitLength, y: (outwardFore.y - outwardUpper.y) / splitLength }
    : { x: -sourceFrames[0].uy, y: sourceFrames[0].ux };
  for (let row = 0; row <= rows; row++) for (let col = 0; col <= columns; col++) {
    const index = row * (columns + 1) + col, x = width * col / columns, y = -height * row / rows;
    sourceVertices[index * 2] = vertices[index * 2] = x;
    sourceVertices[index * 2 + 1] = vertices[index * 2 + 1] = y;
    uvs[index * 2] = col / columns; uvs[index * 2 + 1] = row / rows;
    coordinates.push(sourceFrames.map(bone => {
      const dx = x - bone.x, dy = y - bone.y;
      return { along: (dx * bone.ux + dy * bone.uy) / bone.length, across: -dx * bone.uy + dy * bone.ux };
    }));
    const ex = x - sourcePose[1].x, ey = y - sourcePose[1].y;
    // The blend widens with radius instead of accumulating unbounded shear
    // along a horizontal strip across the entire image.
    const elbowBand = Math.max(elbowRadius, Math.hypot(ex, ey) * .16);
    const fore = smooth((ex * split.x + ey * split.y + elbowBand) / (2 * elbowBand));
    const wx = x - sourcePose[2].x, wy = y - sourcePose[2].y;
    const hand = smooth((wx * sourceFrames[2].ux + wy * sourceFrames[2].uy + wristRadius) / (2 * wristRadius));
    const weight = [1 - fore, fore * (1 - hand), fore * hand];
    weights.push(weight);
    mobility[index] = Math.max(4 * fore * (1 - fore), 4 * hand * (1 - hand) * fore);
  }
  for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
    const a = row * (columns + 1) + col, b = a + 1, c = a + columns + 1, d = c + 1;
    for (const triangle of [[a, c, b], [b, c, d]]) {
      triangles.push(triangle);
      const upperWeight = triangle.reduce((sum, index) => sum + weights[index][0], 0) / 3;
      partitions[upperWeight >= .5 ? 0 : 1].push(...triangle);
    }
  }
  const alphaStride = alpha?.length === width * height * 4 ? 4 : 1;
  const opaqueAt = (u, v) => {
    if (!alpha) return true;
    const x = clamp(Math.floor(u * width), 0, width - 1), y = clamp(Math.floor(v * height), 0, height - 1);
    return alpha[(y * width + x) * alphaStride + (alphaStride === 4 ? 3 : 0)] > 16;
  };
  const visibleTriangles = triangles.map(triangle => {
    if (!alpha) return true;
    if (triangle.some(index => opaqueAt(uvs[index * 2], uvs[index * 2 + 1]))) return true;
    return opaqueAt(triangle.reduce((sum, index) => sum + uvs[index * 2], 0) / 3,
      triangle.reduce((sum, index) => sum + uvs[index * 2 + 1], 0) / 3);
  });
  const activeTriangles = triangles.map((_, index) => index).filter(index => visibleTriangles[index]);
  const sourceArea = width / columns * height / rows * .5;
  let diagnostics = { invertedTriangles: 0, correctedTriangles: 0, minimumAreaRatio: 1, maximumAreaRatio: 1 };

  function update(target, options = {}) {
    const targetFrames = makeFrames(readPose(target));
    const lengthScale = targetFrames.map((bone, i) => bone.length / sourceFrames[i].length);
    const specifiedThickness = options.thicknessScale ?? thicknessScale;
    const widthScale = typeof specifiedThickness === 'number' ? [specifiedThickness, specifiedThickness, specifiedThickness]
      : specifiedThickness ?? [lengthScale[0], lengthScale[1], lengthScale[1]];
    if (widthScale.length !== 3 || widthScale.some(scale => !(scale > 0))) throw new Error('Arm thickness scales must be positive.');
    for (let index = 0; index < count; index++) {
      let x = 0, y = 0, areaScale = 0;
      for (let boneIndex = 0; boneIndex < 3; boneIndex++) {
        const bone = targetFrames[boneIndex], coordinate = coordinates[index][boneIndex], weight = weights[index][boneIndex];
        const along = coordinate.along * bone.length, across = coordinate.across * widthScale[boneIndex];
        x += weight * (bone.x + bone.ux * along - bone.uy * across);
        y += weight * (bone.y + bone.uy * along + bone.ux * across);
        areaScale += weight * lengthScale[boneIndex] * widthScale[boneIndex];
      }
      vertices[index * 2] = x; vertices[index * 2 + 1] = y; expectedScale[index] = areaScale;
    }
    // Project only flexible joint vertices out of collapsed triangles. Rigid
    // limb vertices keep their cross sections and target landmark coordinates.
    // This is a local cage correction, not a new rotation of the painted skin.
    const changed = new Set();
    let repair = activeTriangles.filter(index => {
      const [a, b, c] = triangles[index];
      const expected = sourceArea * (expectedScale[a] + expectedScale[b] + expectedScale[c]) / 3;
      return signedArea(vertices, a, b, c) < expected * .12;
    });
    // A narrow one-ring region is sufficient; transparent canvas triangles
    // never enter the solver when the image alpha is supplied.
    const repairVertices = new Set(repair.flatMap(index => triangles[index]));
    repair = activeTriangles.filter(index => triangles[index].some(vertex => repairVertices.has(vertex)));
    for (let iteration = 0; iteration < (options.areaIterations ?? areaIterations); iteration++) {
      let corrections = 0;
      for (const triangleIndex of repair) {
        const [a, b, c] = triangles[triangleIndex];
        const expected = sourceArea * (expectedScale[a] + expectedScale[b] + expectedScale[c]) / 3;
        const area = signedArea(vertices, a, b, c), minimum = expected * .12;
        if (area >= minimum) continue;
        const ax = vertices[a * 2], ay = vertices[a * 2 + 1], bx = vertices[b * 2], by = vertices[b * 2 + 1];
        const cx = vertices[c * 2], cy = vertices[c * 2 + 1];
        const gradients = [[(by - cy) * .5, (cx - bx) * .5], [(cy - ay) * .5, (ax - cx) * .5], [(ay - by) * .5, (bx - ax) * .5]];
        const indexes = [a, b, c];
        const denominator = indexes.reduce((sum, index, i) => sum + Math.max(.08, mobility[index]) * (gradients[i][0] ** 2 + gradients[i][1] ** 2), 0);
        if (denominator < EPSILON) continue;
        const correction = (minimum - area) / denominator;
        indexes.forEach((index, i) => {
          vertices[index * 2] += correction * Math.max(.08, mobility[index]) * gradients[i][0];
          vertices[index * 2 + 1] += correction * Math.max(.08, mobility[index]) * gradients[i][1];
        });
        changed.add(triangleIndex); corrections++;
      }
      if (!corrections) break;
    }
    let invertedTriangles = 0, minimumAreaRatio = Infinity, maximumAreaRatio = -Infinity;
    for (const index of activeTriangles) {
      const [a, b, c] = triangles[index];
      const expected = sourceArea * (expectedScale[a] + expectedScale[b] + expectedScale[c]) / 3;
      const ratio = signedArea(vertices, a, b, c) / expected;
      if (ratio <= 0) invertedTriangles++;
      minimumAreaRatio = Math.min(minimumAreaRatio, ratio); maximumAreaRatio = Math.max(maximumAreaRatio, ratio);
    }
    diagnostics = { invertedTriangles, correctedTriangles: changed.size, minimumAreaRatio, maximumAreaRatio };
    return diagnostics;
  }
  return { vertices, sourceVertices, uvs, partitions, triangles, visibleTriangles, update, get diagnostics() { return diagnostics; } };
}
