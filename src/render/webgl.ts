import type { Settings } from '../options';
import { surfaceMaps } from './glyphs';
import { bandMesh } from './mesh';
import { ENVIRONMENT, ENVIRONMENT_VERTEX, VERTEX, FRAGMENT } from './shaders';

export { glints } from './glints';
export { BandFrame, PROFILE } from './mesh';

/**
 * Share a WebGL surface per document. Photos stay on the 2D canvas and never become WebGL textures.
 */
const studios = new WeakMap<Document, MetalStudio | null>();

/** Compile and link the two stages of a WebGL program. */
function programFor(gl: WebGL2RenderingContext, vertex: string, fragment: string): WebGLProgram {
	const program = gl.createProgram();
	for (const [type, src] of [
		[gl.VERTEX_SHADER, vertex],
		[gl.FRAGMENT_SHADER, fragment],
	] as const) {
		const shader = gl.createShader(type)!;
		gl.shaderSource(shader, src);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
		// WebGL releases the shader after detachment.
		gl.deleteShader(shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
		const error = gl
			.getAttachedShaders(program)!
			.map(s => gl.getShaderInfoLog(s))
			.join(' ');
		gl.deleteProgram(program);
		throw new Error('FrodoSlider shader: ' + error);
	}
	gl.useProgram(program);
	return program;
}

/** Render the reflection map to a texture with a fullscreen triangle, then generate mipmaps. */
function buildEnvironment(gl: WebGL2RenderingContext): void {
	const bake = programFor(gl, ENVIRONMENT_VERTEX, ENVIRONMENT);
	gl.activeTexture(gl.TEXTURE1);
	const sky = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, sky);
	gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1024, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
	gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
	const fb = gl.createFramebuffer();
	gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
	gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sky, 0);
	if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
		throw new Error('FrodoSlider: reflection buffer unavailable');
	gl.viewport(0, 0, 1024, 512);
	gl.drawArrays(gl.TRIANGLES, 0, 3);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	gl.deleteFramebuffer(fb);
	gl.deleteProgram(bake);
	gl.generateMipmap(gl.TEXTURE_2D);
	gl.activeTexture(gl.TEXTURE0);
}

type UniformLocations = Record<'basis' | 'size' | 'letters', WebGLUniformLocation | null>;

/** Mesh, shaders, textures and intermediate buffer shared by sliders in one document. */
export class MetalStudio {
	readonly canvas: HTMLCanvasElement;
	readonly users = new Set<{ refresh(): void }>();
	active = false;

	private readonly gl: WebGL2RenderingContext;
	private locations!: UniformLocations;
	private count!: number;

	constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
		this.canvas = canvas;
		this.gl = gl;
		this.setup();
		// Fall back to Canvas 2D on loss. Rebuild resources and repaint all users on restoration.
		canvas.addEventListener('webglcontextlost', event => {
			event.preventDefault();
			this.active = false;
			this.redraw();
		});
		canvas.addEventListener('webglcontextrestored', () => {
			try {
				this.setup();
			} catch {
				this.active = false;
			}
			this.redraw();
		});
	}

	/** Ask each registered ring to repaint its cached pose. */
	private redraw(): void {
		for (const ring of this.users) ring.refresh();
	}

	/** Initialize the mesh, uniforms and textures for a new or restored context. */
	private setup(): void {
		const gl = this.gl;
		buildEnvironment(gl);
		const program = programFor(gl, VERTEX, FRAGMENT);
		gl.uniform1i(gl.getUniformLocation(program, 'sky'), 1);
		const uniform = (name: keyof UniformLocations) => gl.getUniformLocation(program, name);
		this.locations = {
			basis: uniform('basis'),
			size: uniform('size'),
			letters: uniform('letters'),
		};

		const { vertices, indices } = bandMesh();
		this.count = indices.length;
		gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
		// Each 28-byte vertex contains four geometry values and three tangent and texture values.
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0);
		gl.enableVertexAttribArray(1);
		gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16);
		gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
		const { w, h, bytes } = surfaceMaps(this.canvas.ownerDocument);
		gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
		gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
		gl.generateMipmap(gl.TEXTURE_2D);
		const ext = gl.getExtension('EXT_texture_filter_anisotropic');
		if (ext)
			gl.texParameterf(
				gl.TEXTURE_2D,
				ext.TEXTURE_MAX_ANISOTROPY_EXT,
				Math.min(4, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT))
			);
		gl.enable(gl.DEPTH_TEST);
		gl.enable(gl.CULL_FACE);
		gl.clearColor(0, 0, 0, 0);
		gl.viewport(0, 0, this.canvas.width, this.canvas.height);
		this.active = !gl.isContextLost() && gl.getError() === gl.NO_ERROR;
	}

	/** Draw the band. Copy the result before another slider reuses the shared buffer. */
	draw(pixels: number, basis: number[], options: Settings): HTMLCanvasElement | null {
		if (!this.active || this.gl.isContextLost()) return null;
		const gl = this.gl,
			u = this.locations;
		if (pixels !== this.canvas.width || pixels !== this.canvas.height) {
			this.canvas.width = this.canvas.height = pixels;
			gl.viewport(0, 0, pixels, pixels);
		}
		gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
		gl.uniformMatrix3fv(u.basis, false, basis);
		gl.uniform2f(u.size, options.rim, options.depth);
		gl.uniform2f(u.letters, options.inscription ? 1 : 0, options.glow);
		gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
		return this.canvas;
	}
}

/** Get the shared rendering studio, or null when WebGL 2 is unavailable. */
export function getStudio(doc: Document): MetalStudio | null {
	if (!studios.has(doc)) {
		let studio: MetalStudio | null = null;
		try {
			const layer = doc.createElement('canvas');
			const gl = layer.getContext('webgl2', {
				alpha: true,
				antialias: true,
				depth: true,
				premultipliedAlpha: true,
				powerPreference: 'low-power',
			});
			if (gl && gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 4096) studio = new MetalStudio(layer, gl);
		} catch (error) {
			doc.defaultView!.console?.warn('FrodoSlider: Canvas 2D fallback', error);
		}
		// Cache failure to avoid repeated context creation attempts in the same document.
		studios.set(doc, studio);
	}
	return studios.get(doc) ?? null;
}
