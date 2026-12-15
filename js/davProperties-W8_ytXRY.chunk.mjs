import{P as n,F as N,s,g as O,l as c}from"./logger-BV3Zx1vr.chunk.mjs";import{j as x,e as u,b as R,a as k,d as h}from"./index-CauUT5f7.chunk.mjs";import{g as I}from"./index-BJJomqv5.chunk.mjs";function f(t){return Object.prototype.toString.call(t)==="[object Date]"}var j=Object.freeze({NEW:"new",FAILED:"failed",LOADING:"loading",LOCKED:"locked"});function w(t,e){return t.match(e)!==null}function a(t,e){if(t.id&&typeof t.id!="number"&&typeof t.id!="string")throw new Error("Invalid id type of value");if(!t.source)throw new Error("Missing mandatory source");try{new URL(t.source)}catch{throw new Error("Invalid source format, source must be a valid URL")}if(!t.source.startsWith("http")&&!t.source.startsWith("blob:http"))throw new Error("Invalid source format, only http(s) and blob URLs are supported");if(!t.root)throw new Error("Missing mandatory root");if(typeof t.root!="string")throw new Error("Invalid root type");if(!t.root.startsWith("/"))throw new Error("Root must start with a leading slash");if(!t.source.includes(t.root))throw new Error("Root must be part of the source");if(w(t.source,e)){const r=t.source.match(e)[0];if(!t.source.includes(x(r,t.root)))throw new Error("The root must be relative to the service. e.g /files/emma")}if(t.displayname&&typeof t.displayname!="string")throw new Error("Invalid displayname type");if(t.mtime){if(!f(t.mtime))throw new Error("Invalid mtime type");t.mtime=new Date(Date.prototype.getTime.call(t.mtime))}if(t.crtime){if(!f(t.crtime))throw new Error("Invalid crtime type");t.crtime=new Date(Date.prototype.getTime.call(t.crtime))}if(!t.mime||typeof t.mime!="string"||!t.mime.match(/^[-\w.]+\/[-+\w.]+$/gi))throw new Error("Missing or invalid mandatory mime");if("size"in t&&typeof t.size!="number"&&t.size!==void 0)throw new Error("Invalid size type");if("permissions"in t&&t.permissions!==void 0&&!(typeof t.permissions=="number"&&t.permissions>=n.NONE&&t.permissions<=n.ALL))throw new Error("Invalid permissions");if(t.owner&&t.owner!==null&&typeof t.owner!="string")throw new Error("Invalid owner type");if(t.attributes&&typeof t.attributes!="object")throw new Error("Invalid attributes type");if(t.status&&!Object.values(j).includes(t.status))throw new Error("Status must be a valid NodeStatus")}function z(t){t.mtime&&typeof t.mtime=="string"&&!isNaN(Date.parse(t.mtime))&&JSON.stringify(new Date(t.mtime))===JSON.stringify(t.mtime)&&(t.mtime=new Date(t.mtime)),t.crtime&&typeof t.crtime=="string"&&!isNaN(Date.parse(t.crtime))&&JSON.stringify(new Date(t.crtime))===JSON.stringify(t.crtime)&&(t.crtime=new Date(t.crtime))}function A(t){if(t instanceof RegExp)return t;const e=t.match(/(\/?)(.+)\1([a-z]*)/i);if(!e)throw new Error("Invalid regular expression format.");const r=Array.from(new Set(e[3])).filter(i=>"gimsuy".includes(i)).join("");return new RegExp(e[2],r)}var L=class v{_attributes;_data;_knownDavService=/(remote|public)\.php\/(web)?dav/i;readonlyAttributes=Object.entries(Object.getOwnPropertyDescriptors(v.prototype)).filter(e=>typeof e[1].get=="function"&&e[0]!=="__proto__").map(e=>e[0]);handler={set:(e,r,i)=>this.readonlyAttributes.includes(r)?!1:Reflect.set(e,r,i),deleteProperty:(e,r)=>this.readonlyAttributes.includes(r)?!1:Reflect.deleteProperty(e,r)};constructor(...[e,r]){e.mime||(e.mime="application/octet-stream"),z(e),r=A(r||this._knownDavService),a(e,r),this._data={...e,attributes:{}},this._attributes=new Proxy(this._data.attributes,this.handler),this.update(e.attributes??{}),r&&(this._knownDavService=r)}get source(){return this._data.source.replace(/\/$/i,"")}get encodedSource(){if(this.source.startsWith("blob:"))return this.source;const{origin:e}=new URL(this.source);return e+u(this.source.slice(e.length))}get basename(){return R(this.source)}get displayname(){return this._data.displayname||this.basename}set displayname(e){a({...this._data,displayname:e},this._knownDavService),this._data.displayname=e}get extension(){return k(this.source)}get dirname(){return h(this.path)}get mime(){return this._data.mime||"application/octet-stream"}set mime(e){e??="application/octet-stream",a({...this._data,mime:e},this._knownDavService),this._data.mime=e}get mtime(){return this._data.mtime}set mtime(e){const r={...this._data,mtime:e};a(r,this._knownDavService),this._data.mtime=r.mtime}get crtime(){return this._data.crtime}get size(){return this._data.size}set size(e){a({...this._data,size:e},this._knownDavService),this.updateMtime(),this._data.size=e}get attributes(){return this._attributes}get permissions(){return this.source.startsWith("blob:")?this._data.permissions??n.READ:this.owner===null&&!this.isDavResource?n.READ:this._data.permissions!==void 0?this._data.permissions:n.NONE}set permissions(e){a({...this._data,permissions:e},this._knownDavService),this.updateMtime(),this._data.permissions=e}get owner(){return this.isDavResource?this._data.owner:null}get isDavResource(){return w(this.source,this._knownDavService)}get root(){return this._data.root.replace(/^(.+)\/$/,"$1")}get path(){const e=this.source.replace(/^blob:/,""),r=e.indexOf("://"),i=e.slice(0,r),o=e.slice(r+3),l=o.indexOf("/"),_=o.slice(0,l),b=o.slice(l),D=`${i}://${_}${u(b)}`,E=new URL(D);let d=decodeURIComponent(E.pathname);this.isDavResource&&(d=d.split(this._knownDavService).pop());const S=d.indexOf(this.root),$=this.root.replace(/\/$/,"");return d.slice(S+$.length)||"/"}get fileid(){return typeof this._data?.id=="number"?this._data.id:void 0}get id(){if(!(typeof this._data?.id>"u"||typeof this._data.id=="number"&&this._data.id<0))return String(this._data.id)}get status(){return this._data?.status}set status(e){a({...this._data,status:e},this._knownDavService),this._data.status=e}move(e){a({...this._data,source:e},this._knownDavService);const r=this.basename;this._data.source=e,this.displayname===r&&this.basename!==r&&(this.displayname=this.basename)}rename(e){if(e.includes("/"))throw new Error("Invalid basename");this.move(h(this.source)+"/"+e)}updateMtime(){this._data.mtime&&(this._data.mtime=new Date)}update(e){for(const[r,i]of Object.entries(e))try{i===void 0?delete this.attributes[r]:this.attributes[r]=i}catch(o){if(o instanceof TypeError)continue;throw o}}clone(){return new this.constructor(structuredClone(this._data),this._knownDavService)}toJSON(){return JSON.stringify([structuredClone(this._data),this._knownDavService.toString()])}},W=class extends L{constructor(...[t,e]){super(t,e)}get type(){return N.File}},g=["d:getcontentlength","d:getcontenttype","d:getetag","d:getlastmodified","d:creationdate","d:displayname","d:quota-available-bytes","d:resourcetype","nc:has-preview","nc:is-encrypted","nc:mount-type","oc:comments-unread","oc:favorite","oc:fileid","oc:owner-display-name","oc:owner-id","oc:permissions","oc:size","nc:upload_time"],y={d:"DAV:",nc:"http://nextcloud.org/ns",oc:"http://owncloud.org/ns",ocs:"http://open-collaboration-services.org/ns"};function M(t,e={nc:"http://nextcloud.org/ns"}){s.davNamespaces??={...y},s.davProperties??=[...g];const r={...s.davNamespaces,...e};return s.davProperties.find(i=>i===t)?(c.warn(`${t} already registered`,{prop:t}),!1):t.startsWith("<")||t.split(":").length!==2?(c.error(`${t} is not valid. See example: 'oc:fileid'`,{prop:t}),!1):r[t.split(":")[0]]?(s.davProperties.push(t),s.davNamespaces=r,!0):(c.error(`${t} namespace unknown`,{prop:t,namespaces:r}),!1)}function p(){return s.davProperties??=[...g],s.davProperties.map(t=>`<${t} />`).join(" ")}function m(){return s.davNamespaces??={...y},Object.keys(s.davNamespaces).map(t=>`xmlns:${t}="${s.davNamespaces?.[t]}"`).join(" ")}function F(){return`<?xml version="1.0"?>
		<d:propfind ${m()}>
			<d:prop>
				${p()}
			</d:prop>
		</d:propfind>`}function J(){return`<?xml version="1.0"?>
		<oc:filter-files ${m()}>
			<d:prop>
				${p()}
			</d:prop>
			<oc:filter-rules>
				<oc:favorite>1</oc:favorite>
			</oc:filter-rules>
		</oc:filter-files>`}function T(t,e=100){const r=O(),i=r.dav?.search_supports_upload_time,o=r.dav?.search_supports_last_activity?"<nc:last_activity/>":"<d:getlastmodified/>";return`<?xml version="1.0" encoding="UTF-8"?>
<d:searchrequest ${m()}
	xmlns:ns="https://github.com/icewind1991/SearchDAV/ns">
	<d:basicsearch>
		<d:select>
			<d:prop>
				${p()}
			</d:prop>
		</d:select>
		<d:from>
			<d:scope>
				<d:href>/files/${I()?.uid}/</d:href>
				<d:depth>infinity</d:depth>
			</d:scope>
		</d:from>
		<d:where>
			<d:and>
				<d:or>
					<d:not>
						<d:eq>
							<d:prop>
								<d:getcontenttype/>
							</d:prop>
							<d:literal>httpd/unix-directory</d:literal>
						</d:eq>
					</d:not>
					<d:eq>
						<d:prop>
							<oc:size/>
						</d:prop>
						<d:literal>0</d:literal>
					</d:eq>
				</d:or>
				${i?`
						<d:or>
							<d:gt>
								<d:prop>
									<d:getlastmodified/>
								</d:prop>
								<d:literal>${t}</d:literal>
							</d:gt>
							<d:gt>
								<d:prop>
									<nc:upload_time/>
								</d:prop>
								<d:literal>${t}</d:literal>
							</d:gt>
						</d:or>
				`:`
					<d:gt>
						<d:prop>
							<d:getlastmodified/>
						</d:prop>
						<d:literal>${t}</d:literal>
					</d:gt>
				`}
			</d:and>
		</d:where>
		<d:orderby>
			<d:order>
				<d:prop>
					${o}
				</d:prop>
				<d:descending/>
			</d:order>
		</d:orderby>
		<d:limit>
			<d:nresults>${e}</d:nresults>
			<ns:firstresult>0</ns:firstresult>
		</d:limit>
	</d:basicsearch>
</d:searchrequest>`}export{W as F,L as N,T as a,j as b,J as c,F as g,f as i,M as r};
//# sourceMappingURL=davProperties-W8_ytXRY.chunk.mjs.map
