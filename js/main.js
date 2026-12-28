const canvas = document.querySelector("#webgpu-canvas");

    // Change this one value to make the simulation grid larger or finer.
    // Larger values produce larger, blockier cells; smaller values add detail.
    const CELL_SIZE = 2;
    const SPECKLE_DENSITY = 0.03;
    const SPECKLE_STRENGTH = 1.0;
    const COLOR_PALETTE = {
      background: [0.184, 0.237, 0.0, 1.0],
      cell: [0.15, 0.52, 0.48, 1.0],
    };
    const DEFAULT_SETTINGS = {
      dt: 0.06, // Default time step: 0.9
      feed: 0.0260, // Default feed rate: 0.055
      kill: 0.0510, // Default kill rate: 0.062
      da: 0.2097, // Default diffusion rate for A: 1.0
      db: 0.1050, // Default diffusion rate for B: 0.5
    };
    const rdSettings = { ...DEFAULT_SETTINGS };

    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

    const controls = {
      feed: document.querySelector("#feed-range"),
      kill: document.querySelector("#kill-range"),
      da: document.querySelector("#da-range"),
      db: document.querySelector("#db-range"),
    };
    const outputs = {
      feed: document.querySelector("#feed-output"),
      kill: document.querySelector("#kill-output"),
      da: document.querySelector("#da-output"),
      db: document.querySelector("#db-output"),
    };
    let updatingNumberKey = null;

    Object.entries(DEFAULT_SETTINGS).forEach(([key, value]) => {
      if (controls[key]) controls[key].value = String(value);
    });

    function updateSettings() {
      rdSettings.feed = Number(controls.feed.value);
      rdSettings.kill = Number(controls.kill.value);
      rdSettings.da = Number(controls.da.value);
      rdSettings.db = Number(controls.db.value);

      if (updatingNumberKey !== "feed") outputs.feed.value = rdSettings.feed.toFixed(4);
      if (updatingNumberKey !== "kill") outputs.kill.value = rdSettings.kill.toFixed(4);
      if (updatingNumberKey !== "da") outputs.da.value = rdSettings.da.toFixed(3);
      if (updatingNumberKey !== "db") outputs.db.value = rdSettings.db.toFixed(3);
    }

    Object.values(controls).forEach((control) => {
      control.addEventListener("input", updateSettings);
    });

    const numberSettings = [
      { key: "feed", min: 0, max: 0.100, decimals: 4 },
      { key: "kill", min: 0, max: 0.100, decimals: 4 },
      { key: "da", min: 0, max: 1.500, decimals: 3 },
      { key: "db", min: 0, max: 1.500, decimals: 3 },
    ];

    numberSettings.forEach(({ key, min, max, decimals }) => {
      const numberInput = outputs[key];
      const rangeInput = controls[key];

      numberInput.addEventListener("input", () => {
        if (numberInput.value === "") return;
        const value = clamp(Number(numberInput.value), min, max);
        rangeInput.value = String(value);
        rdSettings[key] = value;
        updatingNumberKey = key;
        rangeInput.dispatchEvent(new Event("input"));
        updatingNumberKey = null;
      });

      numberInput.addEventListener("change", () => {
        const value = numberInput.value === ""
          ? rdSettings[key]
          : clamp(Number(numberInput.value), min, max);
        numberInput.value = value.toFixed(decimals);
        rangeInput.value = String(value);
        rdSettings[key] = value;
        updateSettings();
      });
    });

    document.querySelector("#rd-reset").addEventListener("click", () => {
      window.resetReactionDiffusion?.();
    });

    const rdControls = document.querySelector(".rd-controls");
    rdControls?.setAttribute("aria-hidden", "true");

    window.addEventListener("keydown", (event) => {
      if (event.repeat || event.key !== "`") return;
      event.preventDefault();
      const isVisible = rdControls?.classList.toggle("is-visible") ?? false;
      rdControls?.setAttribute("aria-hidden", String(!isVisible));
    });

    updateSettings();

    function startCanvasFallback() {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      let width = 0;
      let height = 0;
      let cols = 0;
      let rows = 0;
      let a = new Float32Array();
      let b = new Float32Array();
      let nextA = new Float32Array();
      let nextB = new Float32Array();
      const offscreen = document.createElement("canvas");
      const offscreenCtx = offscreen.getContext("2d");
      let image = ctx.createImageData(1, 1);

      function seedSpeckle(density = 0.03, strength = 1.0) {
        a.fill(1.0);
        b.fill(0.0);

        for (let i = 0; i < cols * rows; i++) {
          if (Math.random() < density) {
            b[i] = strength * (0.5 + 0.5 * Math.random());
            a[i] = Math.max(0, 1.0 - b[i] * 0.8);
          }
        }
      }

      function resize() {
        const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        cols = Math.ceil(width / CELL_SIZE);
        rows = Math.ceil(height / CELL_SIZE);
        const size = cols * rows;
        a = new Float32Array(size).fill(1);
        b = new Float32Array(size);
        nextA = new Float32Array(size);
        nextB = new Float32Array(size);
        image = ctx.createImageData(cols, rows);
        offscreen.width = cols;
        offscreen.height = rows;
        seedSpeckle(SPECKLE_DENSITY, SPECKLE_STRENGTH);
      }

      function step() {
        const dt = rdSettings.dt;
        const DA = rdSettings.da;
        const DB = rdSettings.db;
        const feed = rdSettings.feed;
        const kill = rdSettings.kill;

        for (let y = 0; y < rows; y++) {
          for (let x = 0; x < cols; x++) {
            const i = y * cols + x;
            const av = a[i];
            const bv = b[i];
            let lapA = -av;
            let lapB = -bv;
            for (let oy = -1; oy <= 1; oy++) {
              for (let ox = -1; ox <= 1; ox++) {
                if (ox === 0 && oy === 0) continue;
                const sx = (x + ox + cols) % cols;
                const sy = (y + oy + rows) % rows;
                const weight =
                  Math.abs(ox) + Math.abs(oy) === 2 ? 0.05 :
                  Math.abs(ox) + Math.abs(oy) === 1 ?
                    (ox === 0 ? 0.28 : 0.12) : 0;
                const si = sy * cols + sx;
                lapA += weight * a[si];
                lapB += weight * b[si];
              }
            }
            const ab2 = av * bv * bv;
            nextA[i] = clamp(av + dt * (DA * lapA - ab2 + feed * (1 - av)), 0, 1);
            nextB[i] = clamp(bv + dt * (DB * lapB + ab2 - (feed + kill) * bv), 0, 1);
          }
        }

        [a, nextA] = [nextA, a];
        [b, nextB] = [nextB, b];
      }

      function render() {
        const pixels = image.data;
        for (let i = 0; i < b.length; i++) {
          const v = clamp((b[i] - 0.02) * 3.2, 0, 1);
          const p = i * 4;
          pixels[p] = Math.round(COLOR_PALETTE.background[0] * 255 * (1 - v) + COLOR_PALETTE.cell[0] * 255 * v);
          pixels[p + 1] = Math.round(COLOR_PALETTE.background[1] * 255 * (1 - v) + COLOR_PALETTE.cell[1] * 255 * v);
          pixels[p + 2] = Math.round(COLOR_PALETTE.background[2] * 255 * (1 - v) + COLOR_PALETTE.cell[2] * 255 * v);
          pixels[p + 3] = 255;
        }
        ctx.imageSmoothingEnabled = false;
        offscreenCtx.putImageData(image, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(offscreen, 0, 0, canvas.width, canvas.height);
      }

      function frame() {
        for (let i = 0; i < 5; i++) step();
        render();
        requestAnimationFrame(frame);
      }

      window.addEventListener("resize", resize);
      window.resetReactionDiffusion = () => seedSpeckle(
        SPECKLE_DENSITY,
        SPECKLE_STRENGTH
      );
      resize();
      requestAnimationFrame(frame);
    }

    async function startWebGPU() {
      if (!navigator.gpu) {
        startCanvasFallback();
        return;
      }

      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) {
        startCanvasFallback();
        return;
      }

      let device;
      try {
        device = await adapter.requestDevice();
      } catch {
        startCanvasFallback();
        return;
      }

      const context = canvas.getContext("webgpu");
      if (!context) {
        startCanvasFallback();
        return;
      }
      const canvasFormat = navigator.gpu.getPreferredCanvasFormat();

      let gridWidth = 0;
      let gridHeight = 0;
      let aBufferA;
      let aBufferB;
      let bBufferA;
      let bBufferB;
      let resBuffer;
      let canvasBuffer;
      let paramsBuffer;
      let killBuffer;
      let computePipeline;
      let renderPipeline;
      let computeBindA;
      let computeBindB;
      let renderBindA;
      let renderBindB;
      let activeA = 0;

      const computeShader = `
        @group(0) @binding(0) var<uniform> res: vec2f;
        @group(0) @binding(1) var<uniform> params: vec4f;
        @group(0) @binding(2) var<uniform> kill: vec4f;
        @group(0) @binding(3) var<storage> a_in: array<f32>;
        @group(0) @binding(4) var<storage, read_write> a_out: array<f32>;
        @group(0) @binding(5) var<storage> b_in: array<f32>;
        @group(0) @binding(6) var<storage, read_write> b_out: array<f32>;

        fn positive_mod(value: i32, size: i32) -> i32 {
          let result = value % size;
          return select(result + size, result, result >= 0);
        }

        fn index(x: i32, y: i32) -> u32 {
          let grid = vec2i(res);
          let px = positive_mod(x, grid.x);
          let py = positive_mod(y, grid.y);
          return u32(py * grid.x + px);
        }

        @compute @workgroup_size(8, 8)
        fn cs(@builtin(global_invocation_id) cell: vec3u) {
          let p = vec3i(cell);
          if (p.x >= i32(res.x) || p.y >= i32(res.y)) { return; }

          let i = index(p.x, p.y);
          let a = a_in[i];
          let b = b_in[i];

          let lap_a =
            0.05 * a_in[index(p.x + 1, p.y + 1)] +
            0.12 * a_in[index(p.x + 1, p.y)] +
            0.05 * a_in[index(p.x + 1, p.y - 1)] +
            0.28 * a_in[index(p.x, p.y - 1)] +
            0.05 * a_in[index(p.x - 1, p.y - 1)] +
            0.12 * a_in[index(p.x - 1, p.y)] +
            0.05 * a_in[index(p.x - 1, p.y + 1)] +
            0.28 * a_in[index(p.x, p.y + 1)] - a;

          let lap_b =
            0.05 * b_in[index(p.x + 1, p.y + 1)] +
            0.12 * b_in[index(p.x + 1, p.y)] +
            0.05 * b_in[index(p.x + 1, p.y - 1)] +
            0.28 * b_in[index(p.x, p.y - 1)] +
            0.05 * b_in[index(p.x - 1, p.y - 1)] +
            0.12 * b_in[index(p.x - 1, p.y)] +
            0.05 * b_in[index(p.x - 1, p.y + 1)] +
            0.28 * b_in[index(p.x, p.y + 1)] - b;

          let dt = params.x;
          let DA = params.y;
          let DB = params.z;
          let feed = params.w;
          let k = kill.x;
          let ab2 = a * b * b;
          let reaction_a = -ab2 + feed * (1.0 - a);
          let reaction_b = ab2 - (feed + k) * b;

          a_out[i] = clamp(a + dt * (DA * lap_a + reaction_a), 0.0, 1.0);
          b_out[i] = clamp(b + dt * (DB * lap_b + reaction_b), 0.0, 1.0);
        }
      `;

      const renderShader = `
        @group(0) @binding(0) var<uniform> res: vec2f;
        @group(0) @binding(2) var<storage> b: array<f32>;
        @group(0) @binding(3) var<uniform> canvas_res: vec2f;

        @vertex
        fn vs(@builtin(vertex_index) vertex_index: u32) -> @builtin(position) vec4f {
          let positions = array<vec2f, 3>(
            vec2f(-1.0, -1.0),
            vec2f(3.0, -1.0),
            vec2f(-1.0, 3.0)
          );
          return vec4f(positions[vertex_index], 0.0, 1.0);
        }

        @fragment
        fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
          let grid_pos = vec2u(
            u32(clamp(pos.x / canvas_res.x, 0.0, 0.9999) * res.x),
            u32(clamp(pos.y / canvas_res.y, 0.0, 0.9999) * res.y)
          );
          let i = grid_pos.y * u32(res.x) + grid_pos.x;
          let val = clamp((b[i] - 0.02) * 3.2, 0.0, 1.0);
          return vec4f(
            ${COLOR_PALETTE.background[0]} + val * (${COLOR_PALETTE.cell[0]} - ${COLOR_PALETTE.background[0]}),
            ${COLOR_PALETTE.background[1]} + val * (${COLOR_PALETTE.cell[1]} - ${COLOR_PALETTE.background[1]}),
            ${COLOR_PALETTE.background[2]} + val * (${COLOR_PALETTE.cell[2]} - ${COLOR_PALETTE.background[2]}),
            ${COLOR_PALETTE.background[3]}
          );
        }
      `;

      function seedGrid(aData, bData) {
        aData.fill(1);
        bData.fill(0);

        for (let i = 0; i < aData.length; i++) {
          if (Math.random() < SPECKLE_DENSITY) {
            bData[i] = SPECKLE_STRENGTH * (0.5 + 0.5 * Math.random());
            aData[i] = Math.max(0, 1.0 - bData[i] * 0.8);
          }
        }
      }

      function resize() {
        const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
        const displayWidth = window.innerWidth;
        const displayHeight = window.innerHeight;
        canvas.width = Math.round(displayWidth * dpr);
        canvas.height = Math.round(displayHeight * dpr);
        canvas.style.width = `${displayWidth}px`;
        canvas.style.height = `${displayHeight}px`;

        gridWidth = Math.ceil(canvas.width / CELL_SIZE);
        gridHeight = Math.ceil(canvas.height / CELL_SIZE);
        const size = gridWidth * gridHeight;

        resBuffer = device.createBuffer({
          size: 8,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(resBuffer, 0, new Float32Array([gridWidth, gridHeight]));

        canvasBuffer = device.createBuffer({
          size: 8,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        });
        device.queue.writeBuffer(canvasBuffer, 0, new Float32Array([canvas.width, canvas.height]));

        const byteSize = size * 4;
        aBufferA = device.createBuffer({ size: byteSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        aBufferB = device.createBuffer({ size: byteSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        bBufferA = device.createBuffer({ size: byteSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        bBufferB = device.createBuffer({ size: byteSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });

        const aData = new Float32Array(size);
        const bData = new Float32Array(size);
        seedGrid(aData, bData);
        device.queue.writeBuffer(aBufferA, 0, aData);
        device.queue.writeBuffer(aBufferB, 0, aData);
        device.queue.writeBuffer(bBufferA, 0, bData);
        device.queue.writeBuffer(bBufferB, 0, bData);

        activeA = 0;
        createBindGroups();
        context.configure({ device, format: canvasFormat, alphaMode: "opaque" });
      }

      function createBindGroups() {
        computeBindA = device.createBindGroup({
          layout: computePipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: resBuffer } },
            { binding: 1, resource: { buffer: paramsBuffer } },
            { binding: 2, resource: { buffer: killBuffer } },
            { binding: 3, resource: { buffer: aBufferA } },
            { binding: 4, resource: { buffer: aBufferB } },
            { binding: 5, resource: { buffer: bBufferA } },
            { binding: 6, resource: { buffer: bBufferB } },
          ],
        });
        computeBindB = device.createBindGroup({
          layout: computePipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: resBuffer } },
            { binding: 1, resource: { buffer: paramsBuffer } },
            { binding: 2, resource: { buffer: killBuffer } },
            { binding: 3, resource: { buffer: aBufferB } },
            { binding: 4, resource: { buffer: aBufferA } },
            { binding: 5, resource: { buffer: bBufferB } },
            { binding: 6, resource: { buffer: bBufferA } },
          ],
        });

        renderBindA = device.createBindGroup({
          layout: renderPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: resBuffer } },
            { binding: 2, resource: { buffer: bBufferA } },
            { binding: 3, resource: { buffer: canvasBuffer } },
          ],
        });
        renderBindB = device.createBindGroup({
          layout: renderPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: resBuffer } },
            { binding: 2, resource: { buffer: bBufferB } },
            { binding: 3, resource: { buffer: canvasBuffer } },
          ],
        });
      }

      paramsBuffer = device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(paramsBuffer, 0, new Float32Array([
        rdSettings.dt,
        rdSettings.da,
        rdSettings.db,
        rdSettings.feed,
      ]));

      killBuffer = device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(killBuffer, 0, new Float32Array([0.062, 0, 0, 0]));

      function updateGPUSettings() {
        if (!paramsBuffer || !killBuffer) return;
        device.queue.writeBuffer(paramsBuffer, 0, new Float32Array([
          rdSettings.dt,
          rdSettings.da,
          rdSettings.db,
          rdSettings.feed,
        ]));
        device.queue.writeBuffer(killBuffer, 0, new Float32Array([
          rdSettings.kill,
          0,
          0,
          0,
        ]));
      }

      Object.values(controls).forEach((control) => {
        control.addEventListener("input", updateGPUSettings);
      });

      window.resetReactionDiffusion = () => {
        const size = gridWidth * gridHeight;
        const aData = new Float32Array(size);
        const bData = new Float32Array(size);
        seedGrid(aData, bData);
        device.queue.writeBuffer(aBufferA, 0, aData);
        device.queue.writeBuffer(aBufferB, 0, aData);
        device.queue.writeBuffer(bBufferA, 0, bData);
        device.queue.writeBuffer(bBufferB, 0, bData);
        activeA = 0;
        updateGPUSettings();
      };

      updateGPUSettings();

      computePipeline = device.createComputePipeline({
        layout: "auto",
        compute: {
          module: device.createShaderModule({ code: computeShader }),
          entryPoint: "cs",
        },
      });
      renderPipeline = device.createRenderPipeline({
        layout: "auto",
        vertex: {
          module: device.createShaderModule({ code: renderShader }),
          entryPoint: "vs",
        },
        fragment: {
          module: device.createShaderModule({ code: renderShader }),
          entryPoint: "fs",
          targets: [{ format: canvasFormat }],
        },
        primitive: { topology: "triangle-list" },
      });

      context.configure({ device, format: canvasFormat, alphaMode: "opaque" });
      resize();

      window.addEventListener("resize", resize);

      function frame() {
        const encoder = device.createCommandEncoder();
        for (let i = 0; i < 5; i++) {
          const pass = encoder.beginComputePass();
          pass.setPipeline(computePipeline);
          pass.setBindGroup(0, activeA === 0 ? computeBindA : computeBindB);
          pass.dispatchWorkgroups(
            Math.ceil(gridWidth / 8),
            Math.ceil(gridHeight / 8)
          );
          pass.end();
          activeA = activeA === 0 ? 1 : 0;
        }

        const renderPass = encoder.beginRenderPass({
          colorAttachments: [{
            view: context.getCurrentTexture().createView(),
            loadOp: "clear",
            clearValue: {
              r: COLOR_PALETTE.background[0],
              g: COLOR_PALETTE.background[1],
              b: COLOR_PALETTE.background[2],
              a: COLOR_PALETTE.background[3],
            },
            storeOp: "store",
          }],
        });
        renderPass.setPipeline(renderPipeline);
        renderPass.setBindGroup(0, activeA === 0 ? renderBindA : renderBindB);
        renderPass.draw(3);
        renderPass.end();
        device.queue.submit([encoder.finish()]);
        requestAnimationFrame(frame);
      }

      requestAnimationFrame(frame);
    }

    startWebGPU();
  
