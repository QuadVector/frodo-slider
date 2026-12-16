import { TAU } from '../math';

/** Radius, depth and the radial and axial components of the profile tangent. */
export type ProfilePoint = [r: number, z: number, dr: number, dz: number];

/**
 * Trace half of the band cross section with four cubic curves, from the outer wall around the rim to the inner wall.
 * @returns Radius, depth and two tangent components per sample for computing normals.
 */
function bandProfile(): ProfilePoint[] {
	const path: ProfilePoint[] = [[1, 0, 0, 1]];
	function arc(count: number, b: number, c: number, d: number, e: number, f: number, g: number): void {
		const [x, y] = path[path.length - 1];
		for (let i = 1; i <= count; i++) {
			const t = i / count,
				s = 1 - t;
			const curve = (a: number, b: number, c: number, d: number) =>
				s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d;
			const deriv = (a: number, b: number, c: number, d: number) =>
				s * s * (b - a) + 2 * s * t * (c - b) + t * t * (d - c);
			path.push([curve(x, b, d, f), curve(y, c, e, g), deriv(x, b, d, f), deriv(y, c, e, g)]);
		}
	}
	arc(12, 1, 0.3, 0.959, 0.62, 0.842, 0.846);
	arc(12, 0.75, 1.024, 0.6, 1.072, 0.42, 1.072);
	arc(12, 0.21, 1.072, 0, 1.063, 0, 1);
	arc(6, 0, 0.7, -0.008, 0.42, -0.008, 0);
	return path;
}

/** Shared cross section used by the mesh and highlight calculations. */
export const PROFILE = bandProfile();

/** Revolve the profile around the z axis and join adjacent slices with triangles. */
export function bandMesh() {
	const path = PROFILE;
	const slices = 256,
		stride = path.length * 2 - 1;
	// Mirror the profile without duplicating its central point.
	const profile = path
		.slice(1)
		.reverse()
		.map<ProfilePoint>(([r, z, dr, dz]) => [r, -z, -dr, dz])
		.concat(path);
	const vertices: number[] = [],
		indices: number[] = [];
	// Coincident end slices use texture coordinates 0 and 1 to close the seam.
	for (let i = 0; i <= slices; i++) {
		const angle = (i * TAU) / slices;
		for (let j = 0; j < stride; j++) {
			vertices.push(Math.cos(angle), Math.sin(angle), ...profile[j], i / slices);
			if (i === slices || j === stride - 1) continue;
			const k = i * stride + j;
			indices.push(k, k + stride, k + 1, k + 1, k + stride, k + stride + 1);
		}
	}
	return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) };
}

/**
 * Transport the local axes across frames so the engraving stays attached to the rotating metal.
 */
export class BandFrame {
	private x = [1, 0, 0];
	private z = [0, 0, 1];

	/** Build a 3 by 3 matrix in column-major order for uniformMatrix3fv. */
	align(bearing: number, shift: number, compression: number): number[] {
		const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
		const z = [Math.cos(bearing) * shift, -Math.sin(bearing) * shift, compression];
		// Use the closest equivalent axis to prevent texture flips as the ring turns edge-on.
		if (dot(z, this.z) < 0) for (let k = 0; k < 3; k++) z[k] = -z[k];
		const d = dot(this.x, z) / (1 + dot(this.z, z));
		const x = this.x.map((v, k) => v - d * (z[k] + this.z[k]));
		const len = Math.hypot(...x);
		for (let k = 0; k < 3; k++) x[k] /= len;
		const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
		this.x = x;
		this.z = z;
		return [...x, ...y, ...z];
	}
}
