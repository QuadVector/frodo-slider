/**
 * Scale the profile to the requested width and depth and derive normals from the scaled tangent.
 */
export const VERTEX = `#version 300 es
	precision highp float;
	layout(location=0) in vec4 data;
	layout(location=1) in vec3 slope;
	uniform mat3 basis;
	uniform vec2 size;
	out vec3 localPos;
	out vec3 normal;
	out vec3 uv;
	void main() {
		float r = 1.0-(1.0-data.z)*size.x;
		localPos = vec3(data.xy*r, data.w*size.y);
		normal = normalize(vec3(data.xy*slope.y*size.y,-slope.x*size.x));
		vec3 p = basis * localPos;
		gl_Position=vec4(p.xy*0.96, -p.z*0.84,1.);
		uv=vec3(slope.z,data.z,data.w);
	}`;

/** Cover the reflection map with one triangle and no vertex buffer. */
export const ENVIRONMENT_VERTEX = `#version 300 es
	out vec2 p;
	void main(){
		p=vec2((gl_VertexID==1)?3.:-1.,(gl_VertexID==2)?3.:-1.);
		gl_Position=vec4(p,0.,1.);
	}`;

/** Generate an environment panorama when the WebGL resources are initialized. */
export const ENVIRONMENT = `#version 300 es
	precision highp float;
	in vec2 p;
	out vec4 pixel;
	float sq(float x) { return x*x; }
	float spot(vec3 d, vec3 center, float width, float height, float roll, float feather) {
		vec3 l=normalize(center);
		vec3 u=normalize(cross(l,vec3(0,1,0)));
		vec3 v=cross(l,u);
		vec2 p=vec2(dot(d,u),dot(d,v));
		p=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*p;
		vec2 diff=abs(p)-vec2(width,height);
		float edge=length(max(diff,vec2(0)))+min(0.,max(diff.x,diff.y));
		return smoothstep(-feather,feather,-edge)*smoothstep(.0,.45,dot(d,l));
	}

	// Fix the horizon, mountains and lights in world space while the reflected ray moves.
	vec3 studio(vec3 d) {
		float h=d.y+.092*d.x-.12*d.z;
		float m=.095*sin(11.*d.x+3.*d.z)+.058*cos(27.*d.z+4.*d.x)+.022*sin(56.*d.x-11.*d.z);
		float rim=h-.135-.61*m;
		float sky=smoothstep(-.032,.04,rim);
		float streak=0.5+.5*sin(37.*d.z-4.*d.x+8.*d.y);
		float sun=pow(max(0.,dot(d,normalize(vec3(-.69,.55,.49)))),80.);
		float horizon=exp(-sq((rim-.048)*8.));
		vec3 light=vec3(.014,.009,.006);
		light+=vec3(.18,.22,.33)*(sky*(.58+d.y*.4))*(.6+.42*d.z+.1*streak);
		light+=vec3(2.4,1.48,.81)*horizon*sky*(.57+.4*d.x+.072*streak);
		light+=vec3(1.2,.72,.35)*exp(-sq((h+.58-.16*d.x-.17*d.z)*6.));
		light+=vec3(.62,.44,.29)*exp(-sq((d.y+.90)*10.));
		light+=vec3(.27,.20,.14)*exp(-sq((h+.08+.065*m)*14.))*streak;
		// Narrow light sources create streaks beside the main highlight.
		light+=vec3(2.7,2.4,2.1)*spot(d,vec3(-.68,.65,.41),.45,.09,-.29,.048);
		light+=vec3(1.95,1.72,1.2)*spot(d,vec3(-.49,.89,.2),.53,.022,-.34,.04);
		light+=vec3(4.,3.4,2.1)*spot(d,vec3(.70,.17,.68),.044,.6,.24,.046);
		light+=vec3(1.66,1.41,1.22)*spot(d,vec3(-.82,-.26,.34),.092,.49,-.50,.075);
		light+=vec3(4.2,3.55,3.05)*spot(d,vec3(.38,-.75,-.53),.52,.04,.38,.037);
		light+=vec3(1.16,.9,.42)*spot(d,vec3(.3,.16,-1.),.61,.12,-.36,.16);
		light+=vec3(1.8,1.71,1.29)*spot(d,vec3(.28,.44,1.),.40,.065,-.14,.095);
		light+=vec3(2.12,1.29,.54)*spot(d,vec3(-.38,-.15,.85),.11,.12,-.15,.11);
		light+=vec3(.51,.32,.13)*spot(d,vec3(-.20,-.16,.91),.046,.34,-.15,.1);
		light+=vec3(15.,14.,11.)*sun;
		light+=vec3(19.,15.,12.)*pow(max(0.,dot(d,normalize(vec3(.34,-.53,.81)))),380.);
		light+=vec3(2.5,2.1,1.5)*spot(d,vec3(-.32,.42,-.8),.025,.35,.4,.066);
		light+=vec3(1.95,1.73,1.04)*spot(d,vec3(.06,-.24,.95),.038,.154,.82,.057);
		light+=vec3(.64,.46,.24)*exp(-sq((d.z+.28+.28*d.x)*18.))*smoothstep(-.4,.4,d.y);
		light+=vec3(.8,.57,.27)*exp(-sq((d.z-.68+.15*d.x)*18.))*smoothstep(-.6,.6,d.y);
		light+=vec3(19.,12.,6.)*pow(max(0.,dot(d,normalize(vec3(.83,-.47,.37)))),195.);
		return light;
	}

	void main(){
		float a=p.x*3.14159265, b=p.y*1.57079633;
		vec3 d=vec3(cos(b)*cos(a),sin(b),cos(b)*sin(a));
		// Encode logarithmic brightness in eight bits per channel.
		pixel=vec4(log2(1.+studio(d))*.2,1.);
	}`;

/** Combine the gold surface, reflections and engraving in the fragment shader. */
export const FRAGMENT = `#version 300 es
	precision highp float;
	uniform mat3 basis;
	uniform vec2 size;
	// Gold reflectance at normal incidence and the tint of the engraving.
	const vec3 GOLD_F0 = vec3(.99, .53, .127);
	const vec3 FLAME = vec3(1., .197, .023);
	uniform vec2 letters;
	uniform sampler2D marks;
	in vec3 localPos;
	in vec3 normal;
	in vec3 uv;
	out vec4 pixel;

	float sq(float x) { return x*x; }
	uniform sampler2D sky;
	// Use coarser mip levels for faster ray variation, then decode linear brightness.
	vec3 studio(vec3 d) {
		vec2 uv=vec2(0.5+atan(d.z,d.x)*0.159154943,0.5+asin(clamp(d.y,-1.,1.))*.318309886);
		float lod=log2(max(length(dFdx(d)),length(dFdy(d)))*119.+1.2);
		return exp2(textureLod(sky,uv,lod).rgb*5.)-1.;
	}

	void main(){
		vec3 p=basis*localPos;
		vec3 view=normalize(vec3(-.095*p.xy,1.));
		vec3 raw=normalize(normal);
		vec3 radial=normalize(vec3(localPos.xy,0.));
		vec3 tangent=vec3(-radial.y,radial.x,0.);
		vec3 across=cross(raw,tangent);
		float r=uv.y, z=uv.z;
		float outer=smoothstep(.35,.8,r);
		float face=smoothstep(.71,.95,abs(basis[2].z));
		// Vary the pattern height with depth on the wall and radius on the face.
		float sideV=0.5+.77*z;
		float faceV=.5+(r-.46)*1.7;
		vec3 bandText=texture(marks,vec2(uv.x,clamp(sideV,.0,1.))).rgb;
		vec3 faceText=texture(marks,vec2(uv.x*2.,clamp(faceV,.0,1.))).rgb;
		vec3 ink=bandText*(1.-smoothstep(.65,.78,abs(z)))*mix(.135,.96,outer);
		ink+=faceText*.90*face*(1.-smoothstep(.26,.30,abs(r-.46)))*smoothstep(.84,1.03,abs(z));
		ink*=letters.x;
		// Perturb the local normal with fine polishing marks.
		float grain=texture(marks,vec2(uv.x*2.,z*1.6+r*.57)).a-.502;
		float grain2=texture(marks,vec2(uv.x*3.,z*.48+r*.44)).a-.502;
		float polish=texture(marks,vec2(uv.x,z*.51+r*.33),-0.8).a-.502;
		float ripple=.0033*sin(uv.x*125.664+10.*z)+.0045*sin(uv.x*81.681-3.*r);
		ripple+=.0023*cos(uv.x*263.89+15.*z);
		vec3 n=normalize(basis*(raw+across*(.062*grain+.059*grain2+ripple)+tangent*(.024*grain2)));
		float v=clamp(dot(n,view),0.,1.);
		vec3 ref=reflect(-view,n);
		vec3 source=studio(ref);

		float inside=1.-smoothstep(.015,.22,r);
		// The height of the second cylinder intersection determines whether the opposite wall is visible.
		vec3 dir=transpose(basis)*ref;
		float path=-2.*dot(localPos.xy,dir.xy)/max(.001,dot(dir.xy,dir.xy));
		vec3 hit=localPos+dir*max(0.,path);
		float other=inside*smoothstep(.02,.13,path)*(1.-smoothstep(.79,1.15,abs(hit.z)/size.y));
		source=mix(source,vec3(.59,.31,.095)*(1.+.62*sin(hit.x*13.+hit.y*5.)),other*.86);
		float ao=mix(1.,.31+.46*abs(z),inside);
		// Increase grazing reflections using the Schlick approximation.
		vec3 F=GOLD_F0+(1.-GOLD_F0)*pow(1.-v,5.);
		vec3 color=F*(source*ao+vec3(.009,.006,.003))*(1.+.49*grain+.28*grain2);
		color+=vec3(.012,.006,.001)*outer;
		// Darken recessed edges before adding the glow.
		color*=1.-clamp(ink.r*1.95+ink.g*1.7,0.,.98);
		color*=.89+.08*cos(r*24.+z*8.)+.16*v+.40*polish;
		// Keep the glow on the metal surface independent of scene lighting.
		float fire=(ink.r*4.7+ink.g*1.78+ink.b*.78)*letters.y;
		color+=FLAME*fire;
		// Lift green and blue toward white at the center of the brightest strokes.
		color+=vec3(.0,.49,.92)*sq(ink.r*letters.y);
		// Tone-map and gamma-correct the output.
		color=1.-exp(-color*vec3(1.23,1.14,1.04));
		color*=.61+.39*smoothstep(.0,.28,v);
		pixel=vec4(pow(max(color,vec3(0.)),vec3(.45455)),1.);
	}`;
