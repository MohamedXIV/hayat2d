let wasm;

const cachedTextDecoder = (typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }) : { decode: () => { throw Error('TextDecoder not available') } } );

if (typeof TextDecoder !== 'undefined') { cachedTextDecoder.decode(); };

let cachedUint8ArrayMemory0 = null;

function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return cachedTextDecoder.decode(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}
/**
 * Thin WASM host handle owning a single CoreDocument and its latest evaluated DrawList.
 *
 * Buffer ownership contract:
 * - All geometry, matrix, and texture getters return freshly copied JS TypedArrays (`Vec<T>` ->
 *   `Float32Array` / `Uint32Array` / `Uint8Array`) so WASM linear memory growth can never
 *   invalidate views held by TypeScript callers or renderer adapters.
 * - Callers must call `free()` (wrapped by SDK `dispose()`) when done.
 * @returns {Uint8Array}
 */
export function sample_psd_bytes() {
    const ret = wasm.sample_psd_bytes();
    var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
    wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
    return v1;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_export_0.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedFloat32ArrayMemory0 = null;

function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

let WASM_VECTOR_LEN = 0;

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

let cachedUint32ArrayMemory0 = null;

function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

function passArray32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getUint32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArray8ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 1, 1) >>> 0;
    getUint8ArrayMemory0().set(arg, ptr / 1);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

const cachedTextEncoder = (typeof TextEncoder !== 'undefined' ? new TextEncoder('utf-8') : { encode: () => { throw Error('TextEncoder not available') } } );

const encodeString = (typeof cachedTextEncoder.encodeInto === 'function'
    ? function (arg, view) {
    return cachedTextEncoder.encodeInto(arg, view);
}
    : function (arg, view) {
    const buf = cachedTextEncoder.encode(arg);
    view.set(buf);
    return {
        read: arg.length,
        written: buf.length
    };
});

function passStringToWasm0(arg, malloc, realloc) {

    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }

    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = encodeString(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function isLikeNone(x) {
    return x === undefined || x === null;
}

const HayatWasmEngineFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_hayatwasmengine_free(ptr >>> 0, 1));

export class HayatWasmEngine {

    static __wrap(ptr) {
        ptr = ptr >>> 0;
        const obj = Object.create(HayatWasmEngine.prototype);
        obj.__wbg_ptr = ptr;
        HayatWasmEngineFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }

    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        HayatWasmEngineFinalization.unregister(this);
        return ptr;
    }

    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_hayatwasmengine_free(ptr, 0);
    }
    /**
     * Returns the stable project identifier owned by this document.
     * @returns {string}
     */
    project_id() {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.hayatwasmengine_project_id(this.__wbg_ptr);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * Returns JSON HistoryStateSnapshot describing the bounded Undo/Redo stack.
     * @returns {string}
     */
    history_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_history_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Resets transient spring physics state to equilibrium and re-evaluates the DrawList.
     */
    reset_physics() {
        const ret = wasm.hayatwasmengine_reset_physics(this.__wbg_ptr);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Returns JSON TimelineSnapshot for the active animation clip, or null if none exists.
     * @returns {string | undefined}
     */
    timeline_json() {
        const ret = wasm.hayatwasmengine_timeline_json(this.__wbg_ptr);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        let v1;
        if (ret[0] !== 0) {
            v1 = getStringFromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v1;
    }
    /**
     * Validates a candidate custom mesh through hayat-core without JS math duplication.
     * @param {number} mesh_id
     * @param {Float32Array} positions
     * @param {Float32Array} uvs
     * @param {Uint32Array} indices
     * @returns {number}
     */
    validate_mesh(mesh_id, positions, uvs, indices) {
        const ptr0 = passArrayF32ToWasm0(positions, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passArrayF32ToWasm0(uvs, wasm.__wbindgen_malloc);
        const len1 = WASM_VECTOR_LEN;
        const ptr2 = passArray32ToWasm0(indices, wasm.__wbindgen_malloc);
        const len2 = WASM_VECTOR_LEN;
        const ret = wasm.hayatwasmengine_validate_mesh(this.__wbg_ptr, mesh_id, ptr0, len0, ptr1, len1, ptr2, len2);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0];
    }
    /**
     * Imports a binary Adobe Photoshop PSD v1 (`8BPS`) file into a Hayat2D document,
     * auto-meshing every layer and preserving an explicit compatibility loss report.
     * @param {Uint8Array} psd_bytes
     * @param {string} project_name
     * @param {number} auto_mesh_density
     * @returns {HayatWasmEngine}
     */
    static from_psd_bytes(psd_bytes, project_name, auto_mesh_density) {
        const ptr0 = passArray8ToWasm0(psd_bytes, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        const ptr1 = passStringToWasm0(project_name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len1 = WASM_VECTOR_LEN;
        const ret = wasm.hayatwasmengine_from_psd_bytes(ptr0, len0, ptr1, len1, auto_mesh_density);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HayatWasmEngine.__wrap(ret[0]);
    }
    /**
     * Scrubs the active animation clip transiently to `time_seconds` and re-evaluates the DrawList.
     * @param {number} time_seconds
     * @returns {string}
     */
    scrub_timeline(time_seconds) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_scrub_timeline(this.__wbg_ptr, time_seconds);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Number of draw items in the evaluated DrawList.
     * @returns {number}
     */
    draw_item_count() {
        const ret = wasm.hayatwasmengine_draw_item_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns JSON array of ParameterSnapshot entries for all 1D parameters in the document.
     * @returns {string}
     */
    parameters_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_parameters_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Switches the active runtime animation clip with optional smoothstep crossfade (seconds)
     * and re-evaluates the DrawList without mutating persisted document_revision.
     * @param {number} clip_id
     * @param {number} crossfade_sec
     * @returns {string}
     */
    set_active_clip(clip_id, crossfade_sec) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_set_active_clip(this.__wbg_ptr, clip_id, crossfade_sec);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Deterministically steps transient timeline playback (optional) and spring physics integration,
     * then re-evaluates the canonical DrawList. Never bumps document_revision.
     * @param {number} dt_seconds
     * @param {boolean} advance_timeline
     */
    step_simulation(dt_seconds, advance_timeline) {
        const ret = wasm.hayatwasmengine_step_simulation(this.__wbg_ptr, dt_seconds, advance_timeline);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Returns JSON metadata for the canonical CoordinateConventions of the evaluated DrawList.
     * @returns {string}
     */
    conventions_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_conventions_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Returns JSON array of ExpressionSnapshot entries for all authored expressions/blend shapes.
     * @returns {string}
     */
    expressions_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_expressions_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Returns JSON array of SceneNodeSummary entries for Parts Hierarchy and MCP inspection.
     * @returns {string}
     */
    scene_nodes_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_scene_nodes_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Updates a node's linear coverage opacity in [0.0, 1.0].
     * @param {number} node_id
     * @param {number} opacity
     */
    set_node_opacity(node_id, opacity) {
        const ret = wasm.hayatwasmengine_set_node_opacity(this.__wbg_ptr, node_id, opacity);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Clears all active expressions back to 0 weight (smooth fade or instant).
     * @param {boolean} instant
     */
    clear_expressions(instant) {
        const ret = wasm.hayatwasmengine_clear_expressions(this.__wbg_ptr, instant);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Copied Uint8Array of straight-alpha 8-bit sRGB RGBA source pixels.
     * @param {number} texture_id
     * @returns {Uint8Array}
     */
    copy_texture_rgba(texture_id) {
        const ret = wasm.hayatwasmengine_copy_texture_rgba(this.__wbg_ptr, texture_id);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayU8FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        return v1;
    }
    /**
     * Returns the persisted document revision counter (unchanged by transient parameter previews).
     * @returns {number}
     */
    document_revision() {
        const ret = wasm.hayatwasmengine_document_revision(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Returns JSON array of PhysicsRigSnapshot entries for all spring physics rigs in the document.
     * @returns {string}
     */
    physics_rigs_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_physics_rigs_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Returns JSON texture dimensions and byte length for a TextureId.
     * @param {number} texture_id
     * @returns {string}
     */
    texture_meta_json(texture_id) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_texture_meta_json(this.__wbg_ptr, texture_id);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Executes a canonical versioned CommandEnvelope through hayat-core's single shared path.
     * Always returns structured JSON `{ status: "ok", result }` or `{ status: "rejected", rejection }`.
     * @param {string} envelope_json
     * @returns {string}
     */
    apply_command_json(envelope_json) {
        let deferred3_0;
        let deferred3_1;
        try {
            const ptr0 = passStringToWasm0(envelope_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            const ret = wasm.hayatwasmengine_apply_command_json(this.__wbg_ptr, ptr0, len0);
            var ptr2 = ret[0];
            var len2 = ret[1];
            if (ret[3]) {
                ptr2 = 0; len2 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred3_0 = ptr2;
            deferred3_1 = len2;
            return getStringFromWasm0(ptr2, len2);
        } finally {
            wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
        }
    }
    /**
     * Clears any active transient Warp Deformer handle preview and re-evaluates the DrawList.
     */
    clear_warp_preview() {
        const ret = wasm.hayatwasmengine_clear_warp_preview(this.__wbg_ptr);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Copied Float32Array of canonical top-left UVs [u0, v0, u1, v1, ...].
     * @param {number} index
     * @returns {Float32Array}
     */
    copy_draw_item_uvs(index) {
        const ret = wasm.hayatwasmengine_copy_draw_item_uvs(this.__wbg_ptr, index);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Constructs a validated engine handle directly from a native `.hayat` JSON project file.
     * @param {string} project_json
     * @returns {HayatWasmEngine}
     */
    static from_document_json(project_json) {
        const ptr0 = passStringToWasm0(project_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.hayatwasmengine_from_document_json(ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HayatWasmEngine.__wrap(ret[0]);
    }
    /**
     * Returns true when all enabled spring physics rigs and expression fades are settled so callers can auto-sleep.
     * @returns {boolean}
     */
    is_physics_settled() {
        const ret = wasm.hayatwasmengine_is_physics_settled(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Returns JSON array of Parameter2DSnapshot entries for all 2D parameters in the document.
     * @returns {string}
     */
    parameters_2d_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_parameters_2d_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Updates a node's canonical 2D transform (radians CCW, column-vector T*R*S).
     * @param {number} node_id
     * @param {number} tx
     * @param {number} ty
     * @param {number} rotation_rad
     * @param {number} sx
     * @param {number} sy
     */
    set_node_transform(node_id, tx, ty, rotation_rad, sx, sy) {
        const ret = wasm.hayatwasmengine_set_node_transform(this.__wbg_ptr, node_id, tx, ty, rotation_rad, sx, sy);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Triggers an expression on/off (optionally exclusively) with smooth fade or instant apply.
     * @param {number} expression_id
     * @param {boolean} exclusive
     * @param {boolean} instant
     * @returns {string}
     */
    trigger_expression(expression_id, exclusive, instant) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_trigger_expression(this.__wbg_ptr, expression_id, exclusive, instant);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Immediately clears all live tracking inputs and smoothed envelope outputs back to 0.
     */
    clear_live_tracking() {
        const ret = wasm.hayatwasmengine_clear_live_tracking(this.__wbg_ptr);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * JSON metadata for draw item at `index`. Geometry buffers are retrieved via typed-array copies.
     * @param {number} index
     * @returns {string}
     */
    draw_item_meta_json(index) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_draw_item_meta_json(this.__wbg_ptr, index);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Returns true when all live tracking attack/release envelopes have settled.
     * @returns {boolean}
     */
    is_tracking_settled() {
        const ret = wasm.hayatwasmengine_is_tracking_settled(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Toggles runtime spring physics evaluation globally without mutating persisted document_revision.
     * @param {boolean} enabled
     */
    set_physics_enabled(enabled) {
        const ret = wasm.hayatwasmengine_set_physics_enabled(this.__wbg_ptr, enabled);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Returns JSON array of WarpDeformerSnapshot entries for all hierarchical warp cages.
     * @returns {string}
     */
    warp_deformers_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_warp_deformers_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Clears any active transient vertex drag preview and re-evaluates the DrawList.
     */
    clear_sculpt_preview() {
        const ret = wasm.hayatwasmengine_clear_sculpt_preview(this.__wbg_ptr);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Number of hidden mask-only source items referenced by active clipping masks.
     * @returns {number}
     */
    mask_only_item_count() {
        const ret = wasm.hayatwasmengine_mask_only_item_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * Picks the closest evaluated mesh vertex on `node_id` within `max_world_dist` of `(world_x, world_y)`.
     * @param {number} node_id
     * @param {number} world_x
     * @param {number} world_y
     * @param {number} max_world_dist
     * @returns {number | undefined}
     */
    pick_vertex_at_world(node_id, world_x, world_y, max_world_dist) {
        const ret = wasm.hayatwasmengine_pick_vertex_at_world(this.__wbg_ptr, node_id, world_x, world_y, max_world_dist);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] === 0x100000001 ? undefined : ret[0];
    }
    /**
     * Sets the transient target weight [0, 1] for an expression (instant or smoothstep fade).
     * @param {number} expression_id
     * @param {number} weight
     * @param {boolean} instant
     * @returns {string}
     */
    set_expression_weight(expression_id, weight, instant) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_set_expression_weight(this.__wbg_ptr, expression_id, weight, instant);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Sets a transient runtime preview value for a 1D parameter and re-evaluates the DrawList.
     * Does NOT mutate persisted defaults, keyforms, or document revision.
     * @param {number} param_id
     * @param {number} value
     * @returns {string}
     */
    set_parameter_preview(param_id, value) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_set_parameter_preview(this.__wbg_ptr, param_id, value);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Copied Uint32Array of authored triangle indices.
     * @param {number} index
     * @returns {Uint32Array}
     */
    copy_draw_item_indices(index) {
        const ret = wasm.hayatwasmengine_copy_draw_item_indices(this.__wbg_ptr, index);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns JSON array of TrackingBindingSnapshot entries for all live tracking / lip-sync bindings.
     * @returns {string}
     */
    tracking_bindings_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_tracking_bindings_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Returns true when all runtime expression fade transitions have reached their targets.
     * @returns {boolean}
     */
    are_expressions_settled() {
        const ret = wasm.hayatwasmengine_are_expressions_settled(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * Stops transient timeline override, resets spring states, and re-evaluates the DrawList.
     */
    clear_timeline_playback() {
        const ret = wasm.hayatwasmengine_clear_timeline_playback(this.__wbg_ptr);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Copied Float32Array of canonical top-left UVs for hidden mask-only source item.
     * @param {number} index
     * @returns {Float32Array}
     */
    copy_mask_only_item_uvs(index) {
        const ret = wasm.hayatwasmengine_copy_mask_only_item_uvs(this.__wbg_ptr, index);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Returns JSON PsdImportReport if this engine was imported from a PSD file, else null.
     * @returns {string | undefined}
     */
    last_import_report_json() {
        const ret = wasm.hayatwasmengine_last_import_report_json(this.__wbg_ptr);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        let v1;
        if (ret[0] !== 0) {
            v1 = getStringFromWasm0(ret[0], ret[1]).slice();
            wasm.__wbindgen_free(ret[0], ret[1] * 1, 1);
        }
        return v1;
    }
    /**
     * Serializes the persisted document state into the canonical versioned native `.hayat` format.
     * @returns {string}
     */
    serialize_document_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_serialize_document_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Sets a transient spring physics rig config preview (for live slider dragging) without
     * mutating persisted document_revision.
     * @param {number} rig_id
     * @param {boolean} enabled
     * @param {number} stiffness
     * @param {number} damping
     * @param {number} input_gain
     * @param {number} velocity_gain
     * @returns {string}
     */
    set_physics_rig_preview(rig_id, enabled, stiffness, damping, input_gain, velocity_gain) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_set_physics_rig_preview(this.__wbg_ptr, rig_id, enabled, stiffness, damping, input_gain, velocity_gain);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Sets a live world-space drag preview for a Warp Deformer handle (with optional soft-brush radius).
     * @param {number} deformer_id
     * @param {number} handle_index
     * @param {number} world_x
     * @param {number} world_y
     * @param {number | null} [brush_radius]
     */
    set_warp_handle_preview(deformer_id, handle_index, world_x, world_y, brush_radius) {
        const ret = wasm.hayatwasmengine_set_warp_handle_preview(this.__wbg_ptr, deformer_id, handle_index, world_x, world_y, isLikeNone(brush_radius) ? 0x100000001 : Math.fround(brush_radius));
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Commits the current effective parameter value as the persisted default in the document.
     * @param {number} param_id
     * @returns {string}
     */
    commit_parameter_default(param_id) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_commit_parameter_default(this.__wbg_ptr, param_id);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Persists the current evaluated deformation at the effective value as an authored keyform.
     * @param {number} param_id
     * @returns {string}
     */
    commit_parameter_keyform(param_id) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_commit_parameter_keyform(this.__wbg_ptr, param_id);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Copied Float32Array of evaluated canonical XY positions [x0, y0, x1, y1, ...].
     * @param {number} index
     * @returns {Float32Array}
     */
    copy_draw_item_positions(index) {
        const ret = wasm.hayatwasmengine_copy_draw_item_positions(this.__wbg_ptr, index);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Constructs a playable engine handle from a validated `HAYAT2D_RUNTIME` v1 JSON bundle.
     * @param {string} bundle_json
     * @returns {HayatWasmEngine}
     */
    static from_runtime_bundle_json(bundle_json) {
        const ptr0 = passStringToWasm0(bundle_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.hayatwasmengine_from_runtime_bundle_json(ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return HayatWasmEngine.__wrap(ret[0]);
    }
    /**
     * Returns true when live tracking / audio lip-sync input is currently active.
     * @returns {boolean}
     */
    is_live_tracking_enabled() {
        const ret = wasm.hayatwasmengine_is_live_tracking_enabled(this.__wbg_ptr);
        return ret !== 0;
    }
    /**
     * JSON metadata for hidden mask-only source item at `index`.
     * @param {number} index
     * @returns {string}
     */
    mask_only_item_meta_json(index) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_mask_only_item_meta_json(this.__wbg_ptr, index);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Sets a transient runtime opacity preview in [0.0, 1.0] without bumping document_revision.
     * @param {number} node_id
     * @param {number} opacity
     */
    set_node_opacity_preview(node_id, opacity) {
        const ret = wasm.hayatwasmengine_set_node_opacity_preview(this.__wbg_ptr, node_id, opacity);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Sets a transient runtime preview (x, y) for a 2D parameter and re-evaluates the DrawList.
     * @param {number} param_id
     * @param {number} x
     * @param {number} y
     * @returns {string}
     */
    set_parameter_2d_preview(param_id, x, y) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_set_parameter_2d_preview(this.__wbg_ptr, param_id, x, y);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Clears a transient spring physics rig config preview and re-evaluates the DrawList.
     * @param {number} rig_id
     */
    clear_physics_rig_preview(rig_id) {
        const ret = wasm.hayatwasmengine_clear_physics_rig_preview(this.__wbg_ptr, rig_id);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Discards the transient preview for a 1D parameter, reverting to its persisted default.
     * @param {number} param_id
     * @returns {string}
     */
    discard_parameter_preview(param_id) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_discard_parameter_preview(this.__wbg_ptr, param_id);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Picks the closest evaluated Warp Deformer handle within `max_world_dist` of `(world_x, world_y)`.
     * @param {number} deformer_id
     * @param {number} world_x
     * @param {number} world_y
     * @param {number} max_world_dist
     * @returns {number | undefined}
     */
    pick_warp_handle_at_world(deformer_id, world_x, world_y, max_world_dist) {
        const ret = wasm.hayatwasmengine_pick_warp_handle_at_world(this.__wbg_ptr, deformer_id, world_x, world_y, max_world_dist);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] === 0x100000001 ? undefined : ret[0];
    }
    /**
     * Returns JSON RuntimeExportStats for the active rig.
     * @returns {string}
     */
    runtime_export_stats_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_runtime_export_stats_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Enables or disables transient live tracking / audio lip-sync input without bumping document_revision.
     * @param {boolean} enabled
     */
    set_live_tracking_enabled(enabled) {
        const ret = wasm.hayatwasmengine_set_live_tracking_enabled(this.__wbg_ptr, enabled);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Sets a live world-space drag preview for sculpting a mesh vertex (with optional soft-brush radius).
     * @param {number} node_id
     * @param {number} vertex_index
     * @param {number} world_x
     * @param {number} world_y
     * @param {number | null} [brush_radius]
     */
    set_sculpt_preview_vertex(node_id, vertex_index, world_x, world_y, brush_radius) {
        const ret = wasm.hayatwasmengine_set_sculpt_preview_vertex(this.__wbg_ptr, node_id, vertex_index, world_x, world_y, isLikeNone(brush_radius) ? 0x100000001 : Math.fround(brush_radius));
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Clears a transient opacity preview for `node_id` and re-evaluates the DrawList.
     * @param {number} node_id
     */
    clear_node_opacity_preview(node_id) {
        const ret = wasm.hayatwasmengine_clear_node_opacity_preview(this.__wbg_ptr, node_id);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Packages the active rig into a minimal, pruned `HAYAT2D_RUNTIME` v1 JSON bundle for web players.
     * @returns {string}
     */
    export_runtime_bundle_json() {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_export_runtime_bundle_json(this.__wbg_ptr);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Copied Float32Array of column-major 4x4 world matrix.
     * @param {number} index
     * @returns {Float32Array}
     */
    copy_draw_item_world_matrix(index) {
        const ret = wasm.hayatwasmengine_copy_draw_item_world_matrix(this.__wbg_ptr, index);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Copied Uint32Array of authored triangle indices for hidden mask-only source item.
     * @param {number} index
     * @returns {Uint32Array}
     */
    copy_mask_only_item_indices(index) {
        const ret = wasm.hayatwasmengine_copy_mask_only_item_indices(this.__wbg_ptr, index);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Discards the transient runtime preview for a 2D parameter, restoring persisted defaults.
     * @param {number} param_id
     * @returns {string}
     */
    discard_parameter_2d_preview(param_id) {
        let deferred2_0;
        let deferred2_1;
        try {
            const ret = wasm.hayatwasmengine_discard_parameter_2d_preview(this.__wbg_ptr, param_id);
            var ptr1 = ret[0];
            var len1 = ret[1];
            if (ret[3]) {
                ptr1 = 0; len1 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred2_0 = ptr1;
            deferred2_1 = len1;
            return getStringFromWasm0(ptr1, len1);
        } finally {
            wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
        }
    }
    /**
     * Applies an atomic, undoable `ReplaceTexture` command passing RGBA pixels as a Uint8Array
     * rather than serializing large binary pixel arrays through JSON.
     * @param {string} command_id
     * @param {number} base_revision
     * @param {string} actor_label
     * @param {number} texture_id
     * @param {number} width
     * @param {number} height
     * @param {Uint8Array} straight_srgb_rgba
     * @returns {string}
     */
    replace_texture_command_json(command_id, base_revision, actor_label, texture_id, width, height, straight_srgb_rgba) {
        let deferred5_0;
        let deferred5_1;
        try {
            const ptr0 = passStringToWasm0(command_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            const ptr1 = passStringToWasm0(actor_label, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len1 = WASM_VECTOR_LEN;
            const ptr2 = passArray8ToWasm0(straight_srgb_rgba, wasm.__wbindgen_malloc);
            const len2 = WASM_VECTOR_LEN;
            const ret = wasm.hayatwasmengine_replace_texture_command_json(this.__wbg_ptr, ptr0, len0, base_revision, ptr1, len1, texture_id, width, height, ptr2, len2);
            var ptr4 = ret[0];
            var len4 = ret[1];
            if (ret[3]) {
                ptr4 = 0; len4 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred5_0 = ptr4;
            deferred5_1 = len4;
            return getStringFromWasm0(ptr4, len4);
        } finally {
            wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
        }
    }
    /**
     * Copied Float32Array of evaluated canonical XY positions for hidden mask-only source item.
     * @param {number} index
     * @returns {Float32Array}
     */
    copy_mask_only_item_positions(index) {
        const ret = wasm.hayatwasmengine_copy_mask_only_item_positions(this.__wbg_ptr, index);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Pushes a normalized LiveTrackingFrame JSON payload into Rust core (enabling live tracking if off)
     * and re-evaluates the DrawList without mutating persisted document_revision.
     * @param {string} frame_json
     */
    push_live_tracking_frame_json(frame_json) {
        const ptr0 = passStringToWasm0(frame_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.hayatwasmengine_push_live_tracking_frame_json(this.__wbg_ptr, ptr0, len0);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
    /**
     * Applies an atomic, undoable `ImportPartLayer` command with binary RGBA bytes and Rust
     * alpha-contour auto-meshing so Studio can add PNG/WebP artwork layers without JSON bloat.
     * @param {string} command_id
     * @param {number} base_revision
     * @param {string} actor_label
     * @param {string} name
     * @param {number | null | undefined} parent_id
     * @param {number} draw_order
     * @param {number} width
     * @param {number} height
     * @param {number} pos_x
     * @param {number} pos_y
     * @param {number} target_width
     * @param {number} opacity
     * @param {boolean} visible
     * @param {number} auto_mesh_density
     * @param {Uint8Array} straight_srgb_rgba
     * @returns {string}
     */
    import_part_layer_command_json(command_id, base_revision, actor_label, name, parent_id, draw_order, width, height, pos_x, pos_y, target_width, opacity, visible, auto_mesh_density, straight_srgb_rgba) {
        let deferred6_0;
        let deferred6_1;
        try {
            const ptr0 = passStringToWasm0(command_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len0 = WASM_VECTOR_LEN;
            const ptr1 = passStringToWasm0(actor_label, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len1 = WASM_VECTOR_LEN;
            const ptr2 = passStringToWasm0(name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            const len2 = WASM_VECTOR_LEN;
            const ptr3 = passArray8ToWasm0(straight_srgb_rgba, wasm.__wbindgen_malloc);
            const len3 = WASM_VECTOR_LEN;
            const ret = wasm.hayatwasmengine_import_part_layer_command_json(this.__wbg_ptr, ptr0, len0, base_revision, ptr1, len1, ptr2, len2, isLikeNone(parent_id) ? 0x100000001 : (parent_id) >>> 0, draw_order, width, height, pos_x, pos_y, target_width, opacity, visible, auto_mesh_density, ptr3, len3);
            var ptr5 = ret[0];
            var len5 = ret[1];
            if (ret[3]) {
                ptr5 = 0; len5 = 0;
                throw takeFromExternrefTable0(ret[2]);
            }
            deferred6_0 = ptr5;
            deferred6_1 = len5;
            return getStringFromWasm0(ptr5, len5);
        } finally {
            wasm.__wbindgen_free(deferred6_0, deferred6_1, 1);
        }
    }
    /**
     * Copied Float32Array of column-major 4x4 world matrix for hidden mask-only source item.
     * @param {number} index
     * @returns {Float32Array}
     */
    copy_mask_only_item_world_matrix(index) {
        const ret = wasm.hayatwasmengine_copy_mask_only_item_world_matrix(this.__wbg_ptr, index);
        if (ret[3]) {
            throw takeFromExternrefTable0(ret[2]);
        }
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Constructs an engine handle preloaded with one of the canonical Slice 01–04 fixtures.
     * @param {string} fixture_name
     */
    constructor(fixture_name) {
        const ptr0 = passStringToWasm0(fixture_name, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        const ret = wasm.hayatwasmengine_new(ptr0, len0);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0] >>> 0;
        HayatWasmEngineFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Evaluates the document into an immutable DrawList snapshot owned inside WASM.
     */
    evaluate() {
        const ret = wasm.hayatwasmengine_evaluate(this.__wbg_ptr);
        if (ret[1]) {
            throw takeFromExternrefTable0(ret[0]);
        }
    }
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);

            } catch (e) {
                if (module.headers.get('Content-Type') != 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else {
                    throw e;
                }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);

    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };

        } else {
            return instance;
        }
    }
}

function __wbg_get_imports() {
    const imports = {};
    imports.wbg = {};
    imports.wbg.__wbindgen_init_externref_table = function() {
        const table = wasm.__wbindgen_export_0;
        const offset = table.grow(4);
        table.set(0, undefined);
        table.set(offset + 0, undefined);
        table.set(offset + 1, null);
        table.set(offset + 2, true);
        table.set(offset + 3, false);
        ;
    };
    imports.wbg.__wbindgen_string_new = function(arg0, arg1) {
        const ret = getStringFromWasm0(arg0, arg1);
        return ret;
    };
    imports.wbg.__wbindgen_throw = function(arg0, arg1) {
        throw new Error(getStringFromWasm0(arg0, arg1));
    };

    return imports;
}

function __wbg_init_memory(imports, memory) {

}

function __wbg_finalize_init(instance, module) {
    wasm = instance.exports;
    __wbg_init.__wbindgen_wasm_module = module;
    cachedFloat32ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;


    wasm.__wbindgen_start();
    return wasm;
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (typeof module !== 'undefined') {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();

    __wbg_init_memory(imports);

    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }

    const instance = new WebAssembly.Instance(module, imports);

    return __wbg_finalize_init(instance, module);
}

async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;


    if (typeof module_or_path !== 'undefined') {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (typeof module_or_path === 'undefined') {
        module_or_path = new URL('hayat_wasm_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    __wbg_init_memory(imports);

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync };
export default __wbg_init;
