const container = document.getElementById('canvas-container');
const infoCard = document.getElementById('info-card');
const dropHint = document.getElementById('drop-zone-hint');

// --- CONFIGURATION & STATE ---
const THEMES = {
    cyber: {
        map: 'https://unpkg.com/three-globe/example/img/earth-night.jpg',
        bump: 'https://unpkg.com/three-globe/example/img/earth-topology.png',
        spec: 'https://unpkg.com/three-globe/example/img/earth-water.png',
        color: 0xffffff,
        atmosphere: 0x00aaff
    },
    realistic: {
        map: 'https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg',
        bump: 'https://unpkg.com/three-globe/example/img/earth-topology.png',
        spec: 'https://unpkg.com/three-globe/example/img/earth-water.png',
        color: 0xffffff,
        atmosphere: 0x4444ff
    },
    political: {
        map: './map.jpg',
        bump: null,
        spec: null,
        color: 0xffffff,
        atmosphere: 0xaaaaaa
    },
    highres: {
        map: 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/8f/Whole_world_-_land_and_oceans_12000.jpg/4096px-Whole_world_-_land_and_oceans_12000.jpg',
        bump: 'https://unpkg.com/three-globe/example/img/earth-topology.png',
        spec: 'https://unpkg.com/three-globe/example/img/earth-water.png',
        color: 0xffffff,
        atmosphere: 0x88ccff
    }
};

let state = {
    theme: 'cyber',
    autoRotate: true,
    pins: [],
    searchQuery: '',
    activeCategories: ['general', 'business', 'event', 'personal'],
    showConnections: false
};

// --- 1. Scene Setup ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020510);

const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.z = 20;

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(window.devicePixelRatio);
container.appendChild(renderer.domElement);

const controls = new THREE.OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.05;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.5;

// Stop rotation when user starts interacting
controls.addEventListener('start', () => {
    controls.autoRotate = false;
    document.getElementById('toggle-rotation').checked = false;
});

// --- 2. Lighting ---
const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);
const sunLight = new THREE.DirectionalLight(0xffffff, 1.0);
sunLight.position.set(50, 30, 50);
scene.add(sunLight);

// --- 3. The Earth ---
const textureLoader = new THREE.TextureLoader();
const earthGroup = new THREE.Group();
scene.add(earthGroup);

const sphereGeo = new THREE.SphereGeometry(5, 64, 64);
const earthMat = new THREE.MeshPhongMaterial({ shininess: 10 });
const earth = new THREE.Mesh(sphereGeo, earthMat);
earthGroup.add(earth);

const atmoGeo = new THREE.SphereGeometry(5.2, 50, 50);
const atmoMat = new THREE.MeshLambertMaterial({
    transparent: true, opacity: 0.2, side: THREE.BackSide, blending: THREE.AdditiveBlending
});
// Atmosphere mesh removed

// Connection lines group
const connectionsGroup = new THREE.Group();
scene.add(connectionsGroup);

// Airplane for flight animation
let airplane = null;
let flightAnimation = {
    active: false,
    currentSegment: 0,
    progress: 0,
    speed: 0.02, // 2x faster // Adjust for faster/slower flight
    path: [],
    isReturning: false
};

function createAirplane() {
    const group = new THREE.Group();

    // Load 3D airplane model
    const loader = new THREE.OBJLoader();

    loader.load(
        './Airplane.obj',
        (object) => {
            console.log('✈️ 3D Airplane model loaded successfully');

            // Apply material to all meshes in the model
            object.traverse((child) => {
                if (child.isMesh) {
                    child.material = new THREE.MeshPhongMaterial({
                        color: 0xffffff,
                        emissive: 0x4dabf7,
                        emissiveIntensity: 0.5,
                        shininess: 100
                    });
                }
            });

            // Scale the model
            object.scale.set(0.0003, 0.0003, 0.0003); // 25% smaller
            // Don't set rotation here, will be handled by lookAt in animation

            group.add(object);
        },
        (xhr) => {
            console.log((xhr.loaded / xhr.total * 100) + '% loaded');
        },
        (error) => {
            console.error('❌ Error loading airplane model:', error);
            // Fallback to simple geometry
            const fallback = new THREE.Mesh(
                new THREE.ConeGeometry(0.2, 0.5, 8),
                new THREE.MeshPhongMaterial({
                    color: 0x4dabf7,
                    emissive: 0x00a8cc,
                    emissiveIntensity: 0.8
                })
            );
            fallback.rotation.x = Math.PI / 2;
            group.add(fallback);
        }
    );

    return group;
}

// Calculate curved path between two points on sphere
function getCurvedPath(start, end, segments = 50) {
    const pinHeight = 0.2; // 50% smaller
    const pinRadius = 0.075; // 50% smaller
    const points = [];
    for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        // Spherical interpolation
        const angle = Math.acos(start.clone().normalize().dot(end.clone().normalize()));
        const sinAngle = Math.sin(angle);

        if (sinAngle === 0) {
            points.push(start.clone());
            continue;
        }

        const a = Math.sin((1 - t) * angle) / sinAngle;
        const b = Math.sin(t * angle) / sinAngle;

        const point = new THREE.Vector3(
            a * start.x + b * end.x,
            a * start.y + b * end.y,
            a * start.z + b * end.z
        );

        // Lift the path above the sphere surface
        point.normalize().multiplyScalar(5.5);
        points.push(point);
    }
    return points;
}

// --- 4. Logic Functions ---

function applyTheme(themeName) {
    const t = THEMES[themeName];
    if (!t) return;

    if (t.map) earthMat.map = textureLoader.load(t.map);
    if (t.bump) earthMat.bumpMap = textureLoader.load(t.bump); else earthMat.bumpMap = null;
    if (t.spec) earthMat.specularMap = textureLoader.load(t.spec); else earthMat.specularMap = null;

    earthMat.color.setHex(t.color);
    atmoMat.color.setHex(t.atmosphere);

    earthMat.needsUpdate = true;
    state.theme = themeName;
}

function createPinMesh(data) {
    const group = new THREE.Group();

    // Category colors
    const categoryColors = {
        general: 0xff6b6b,
        business: 0x4dabf7,
        event: 0x51cf66,
        personal: 0x9775fa
    };

    const category = data.category || 'general';
    const color = categoryColors[category] || 0xff6b6b;

    // Create 3D pin using cone geometry (25% smaller)
    const coneGeo = new THREE.ConeGeometry(0.047, 0.15, 8);
    const coneMat = new THREE.MeshPhongMaterial({
        color: color,
        emissive: color,
        emissiveIntensity: 0.3,
        shininess: 100
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);

    // Position pin so tip touches globe surface after rotation
    const pinHeight = 0.15;
    cone.position.y = pinHeight; // Move up by full height
    cone.rotation.x = Math.PI; // Point down - now tip is at surface

    // Add a glowing sphere on top (smaller)
    const sphereRadius = 0.1; // 50% smaller
    const sphereGeo = new THREE.SphereGeometry(sphereRadius, 16, 16);
    const sphereMat = new THREE.MeshPhongMaterial({
        color: color,
        emissive: color,
        emissiveIntensity: 0.5
    });
    const sphere = new THREE.Mesh(sphereGeo, sphereMat);
    sphere.position.y = pinHeight + sphereRadius; // Touch cone base

    group.add(cone);
    group.add(sphere);

    const pos = new THREE.Vector3(data.pos.x, data.pos.y, data.pos.z);
    group.position.copy(pos);

    const up = pos.clone().normalize();
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);

    group.userData = { isMarker: true, data: data, pinMesh: sphere };

    return group;
}

function addPin(data, save = true, animate = false) {
    // Set default category if not present
    if (!data.category) data.category = 'general';

    const mesh = createPinMesh(data);
    earthGroup.add(mesh);

    if (animate) {
        // Animate pin drop
        mesh.scale.set(0, 0, 0);
        const targetScale = 1;
        let progress = 0;
        const animatePin = () => {
            progress += 0.05;
            if (progress <= 1) {
                const easeOut = 1 - Math.pow(1 - progress, 3);
                mesh.scale.set(easeOut * targetScale, easeOut * targetScale, easeOut * targetScale);
                requestAnimationFrame(animatePin);
            }
        };
        animatePin();
    }

    if (save) {
        state.pins.push(data);
        saveData();
        updateStatistics();
    }

    return mesh;
}

function saveData() {
    localStorage.setItem('globe_v2_pins', JSON.stringify(state.pins));
}

function loadData() {
    const stored = localStorage.getItem('globe_v2_pins');
    if (stored) {
        const pins = JSON.parse(stored);
        pins.forEach(p => addPin(p, false));
        state.pins = pins;
        updateStatistics();
    }
}

function clearData() {
    if (confirm("Tüm pinleri silmek istediğine emin misin?")) {
        localStorage.removeItem('globe_v2_pins');
        location.reload();
    }
}

function updateStatistics() {
    const stats = {
        total: state.pins.length,
        general: state.pins.filter(p => (p.category || 'general') === 'general').length,
        business: state.pins.filter(p => p.category === 'business').length,
        event: state.pins.filter(p => p.category === 'event').length,
        personal: state.pins.filter(p => p.category === 'personal').length
    };

    document.getElementById('stat-total').textContent = stats.total;
    document.getElementById('stat-general').textContent = stats.general;
    document.getElementById('stat-business').textContent = stats.business;
    document.getElementById('stat-event').textContent = stats.event;
    document.getElementById('stat-personal').textContent = stats.personal;
}

function filterPins() {
    earthGroup.children.forEach(child => {
        if (child.userData && child.userData.isMarker) {
            const data = child.userData.data;
            const category = data.category || 'general';

            // Check category filter
            const categoryMatch = state.activeCategories.includes(category);

            // Check search filter
            let searchMatch = true;
            if (state.searchQuery) {
                const query = state.searchQuery.toLowerCase();
                searchMatch = data.title.toLowerCase().includes(query) ||
                    (data.desc && data.desc.toLowerCase().includes(query));
            }

            // Show/hide based on filters
            const shouldShow = categoryMatch && searchMatch;
            child.visible = shouldShow;
        }
    });
}

function drawConnections() {
    // Clear existing connections
    connectionsGroup.children.forEach(child => {
        connectionsGroup.remove(child);
    });

    if (!state.showConnections || state.pins.length < 2) return;

    const visiblePins = earthGroup.children.filter(child =>
        child.userData && child.userData.isMarker && child.visible
    );

    // Draw lines between consecutive pins
    for (let i = 0; i < visiblePins.length - 1; i++) {
        const start = visiblePins[i].position;
        const end = visiblePins[i + 1].position;

        const points = [];
        points.push(start);
        points.push(end);

        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const material = new THREE.LineBasicMaterial({
            color: 0x00ffff,
            transparent: true,
            opacity: 0.4,
            linewidth: 2
        });

        const line = new THREE.Line(geometry, material);
        connectionsGroup.add(line);
    }
}

function startFlightAnimation() {
    if (state.pins.length < 2) {
        alert('En az 2 pin gerekli!');
        return;
    }

    // Create airplane if it doesn't exist
    if (!airplane) {
        airplane = createAirplane();
        scene.add(airplane);
    }

    // Get visible pins
    const visiblePins = earthGroup.children.filter(child =>
        child.userData && child.userData.isMarker && child.visible
    );

    if (visiblePins.length < 2) {
        alert('En az 2 görünür pin gerekli!');
        return;
    }

    // Build flight path: Turkey → all pins → Turkey
    flightAnimation.path = [];
    for (let i = 0; i < visiblePins.length - 1; i++) {
        const start = visiblePins[i].position;
        const end = visiblePins[i + 1].position;
        const segment = getCurvedPath(start, end);
        flightAnimation.path.push(...segment);
    }

    // Add return path to Turkey (first pin)
    const lastPin = visiblePins[visiblePins.length - 1].position;
    const firstPin = visiblePins[0].position;
    const returnPath = getCurvedPath(lastPin, firstPin);
    flightAnimation.path.push(...returnPath);

    // Reset animation state
    flightAnimation.currentSegment = 0;
    flightAnimation.progress = 0;
    flightAnimation.active = true;

    console.log('✈️ Flight animation started!', flightAnimation.path.length, 'points');
}

function stopFlightAnimation() {
    flightAnimation.active = false;
    if (airplane) {
        scene.remove(airplane);
        airplane = null;
    }
    console.log('⏹️ Flight animation stopped');
}

function updateFlightAnimation() {
    if (!flightAnimation.active || !airplane || flightAnimation.path.length === 0) return;

    flightAnimation.progress += flightAnimation.speed;

    const currentIndex = Math.floor(flightAnimation.progress);

    // Check if animation is complete
    if (currentIndex >= flightAnimation.path.length - 1) {
        console.log('✅ Flight animation completed - returned to Turkey');
        stopFlightAnimation();
        return;
    }

    // Get current and next point for interpolation
    const t = flightAnimation.progress - currentIndex;
    const currentPoint = flightAnimation.path[currentIndex];
    const nextPoint = flightAnimation.path[currentIndex + 1];

    // Interpolate position
    airplane.position.lerpVectors(currentPoint, nextPoint, t);

    // Orient airplane to face direction of travel
    // Calculate up vector (pointing away from Earth center)
    const up = airplane.position.clone().normalize();

    // Make airplane look at next point with correct up orientation
    const matrix = new THREE.Matrix4();
    matrix.lookAt(airplane.position, nextPoint, up);
    airplane.quaternion.setFromRotationMatrix(matrix);

    // Adjust rotation to align model correctly
    airplane.rotateY(-Math.PI / 2); // Roll to level wings
    airplane.rotateZ(Math.PI); // Turn around
    airplane.rotateX(Math.PI / 2); // 90-degree correction to level wings
}

function exportData() {
    const dataStr = JSON.stringify(state.pins, null, 2);
    const dataBlob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(dataBlob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `globe_pins_${new Date().toISOString().split('T')[0]}.json`;
    link.click();

    URL.revokeObjectURL(url);
}

function importData(file) {
    const reader = new FileReader();
    reader.onload = function (e) {
        try {
            const importedPins = JSON.parse(e.target.result);
            if (!Array.isArray(importedPins)) {
                alert('Geçersiz dosya formatı!');
                return;
            }

            // Clear existing pins
            earthGroup.children.forEach(child => {
                if (child.userData && child.userData.isMarker) {
                    earthGroup.remove(child);
                }
            });

            // Add imported pins
            state.pins = [];
            importedPins.forEach(pin => addPin(pin, true));

            alert(`${importedPins.length} pin başarıyla içe aktarıldı!`);
        } catch (error) {
            alert('Dosya okuma hatası: ' + error.message);
        }
    };
    reader.readAsText(file);
}

// --- 5. Click-to-Place Pin System ---
let pendingPinData = null;

// File upload button (hidden, triggered programmatically)
const uploadInput = document.createElement('input');
uploadInput.type = 'file';
uploadInput.accept = 'image/*';
uploadInput.style.display = 'none';
document.body.appendChild(uploadInput);

uploadInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
        const file = e.target.files[0];
        if (!file.type.match('image.*')) {
            alert("Sadece resim dosyaları!");
            return;
        }

        const title = prompt("Etkinlik Başlığı:", "Yeni Etkinlik");
        if (!title) return;

        const desc = prompt("Kısa Açıklama:", "Detaylar...");

        const categoryChoice = prompt(
            "Kategori seçin:\n1 - Genel\n2 - İş\n3 - Etkinlik\n4 - Kişisel",
            "1"
        );
        const categories = { '1': 'general', '2': 'business', '3': 'event', '4': 'personal' };
        const category = categories[categoryChoice] || 'general';

        const reader = new FileReader();
        reader.onload = function (f) {
            pendingPinData = {
                image: f.target.result,
                title: title,
                desc: desc || "",
                date: new Date().toLocaleDateString(),
                category: category
            };




            // Show instruction
            dropHint.innerHTML = '🎯 DÜNYADA BİR NOKTAYA ÇİFT TIKLA';
            dropHint.style.display = 'block'; // Ensure it's visible
            dropHint.classList.remove('hidden');
            document.body.style.cursor = 'crosshair';
        };
        reader.readAsDataURL(file);
    }
    uploadInput.value = ''; // Reset input
});

// Button is now in HTML sidebar, just add event listener
const addPinBtn = document.getElementById('btn-add-pin');
addPinBtn.addEventListener('click', () => {
    uploadInput.click();
});

// ESC key to cancel pin placement
window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && pendingPinData) {
        console.log('❌ Pin placement cancelled with ESC');
        pendingPinData = null;
        dropHint.style.display = 'none';
        dropHint.classList.add('hidden');
        document.body.style.cursor = 'default';
        window.lastClickTime = 0;
    }
});

// --- 6. Click/Hover Logic ---
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let selectedPin = null;

// Drag detection to prevent accidental clicks while rotating
let mouseDownPos = { x: 0, y: 0 };
let isDragging = false;
let justFinishedDrag = false;

window.addEventListener('mousedown', (event) => {
    mouseDownPos.x = event.clientX;
    mouseDownPos.y = event.clientY;
    isDragging = false;
    justFinishedDrag = false;
});

window.addEventListener('mousemove', (event) => {
    if (mouseDownPos.x !== 0 || mouseDownPos.y !== 0) {
        const dx = event.clientX - mouseDownPos.x;
        const dy = event.clientY - mouseDownPos.y;
        const distance = Math.sqrt(dx * dx + dy * dy);

        // If moved more than 10 pixels, it's a drag (increased from 5 for easier clicks)
        if (distance > 10) {
            isDragging = true;
        }
    }
});

// Reset on mouseup to allow next click
window.addEventListener('mouseup', () => {
    // If we were dragging, mark it so next click is ignored
    if (isDragging) {
        justFinishedDrag = true;
        // Reset after a short delay
        setTimeout(() => {
            justFinishedDrag = false;
        }, 100);
    }
    isDragging = false;
    mouseDownPos.x = 0;
    mouseDownPos.y = 0;
});

window.addEventListener('click', (event) => {
    console.log('=== CLICK EVENT START ===');

    // Ignore if this was a drag operation OR just finished dragging
    if (isDragging || justFinishedDrag) {
        console.log('❌ Ignoring - drag operation (isDragging:', isDragging, 'justFinished:', justFinishedDrag, ')');
        isDragging = false;
        return;
    }

    // Ignore clicks on UI elements
    if (event.target.closest('.sidebar') || event.target.closest('.info-card') || event.target.id === 'btn-add-pin') {
        console.log('❌ Ignoring - clicked on UI element');
        return;
    }

    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    // If we have pending pin data, require DOUBLE CLICK to place it
    console.log('Pending pin data:', !!pendingPinData);
    if (pendingPinData) {
        console.log('📍 Pin placement mode - checking for double click');

        // Track double-click
        const now = Date.now();
        const timeSinceLastClick = now - (window.lastClickTime || 0);
        window.lastClickTime = now;

        // Require double-click (clicks within 500ms)
        if (timeSinceLastClick > 500) {
            console.log('⚠️ Single click - need double click. Time:', timeSinceLastClick);
            dropHint.innerHTML = '🎯 ÇİFT TIKLA!';
            return;
        }

        console.log('✅ Double click detected! Placing pin...');
        const intersects = raycaster.intersectObject(earth);
        console.log('Earth intersections:', intersects.length);

        if (intersects.length > 0) {
            const point = intersects[0].point;
            console.log('✅ Intersection found at:', point);

            const newPin = {
                pos: { x: point.x, y: point.y, z: point.z },
                ...pendingPinData
            };
            addPin(newPin, true, true);
            drawConnections();

            // Reset - IMPORTANT: Clear hint message
            console.log('🎯 Hiding hint message and resetting cursor');
            pendingPinData = null;
            dropHint.style.display = 'none';
            dropHint.classList.add('hidden');
            document.body.style.cursor = 'default';
            window.lastClickTime = 0;
            console.log('=== PIN PLACED SUCCESSFULLY ===');
        } else {
            console.log('❌ No intersection with Earth');
        }
        return;
    }

    // Otherwise, check for pin clicks
    const intersects = raycaster.intersectObjects(earthGroup.children, true);

    console.log('Click detected, intersections:', intersects.length);

    let found = false;
    for (let i = 0; i < intersects.length; i++) {
        let obj = intersects[i].object;
        console.log('Intersection', i, ':', obj.type, 'Has parent:', !!obj.parent);

        // Check if this object or its parent is a marker
        // Pin structure: Group (marker) -> Cone/Sphere (children)
        let markerObj = null;

        if (obj.userData && obj.userData.isMarker) {
            markerObj = obj;
        } else if (obj.parent && obj.parent.userData && obj.parent.userData.isMarker) {
            markerObj = obj.parent;
        } else if (obj.parent && obj.parent.parent && obj.parent.parent.userData && obj.parent.parent.userData.isMarker) {
            markerObj = obj.parent.parent;
        }

        if (markerObj) {
            console.log('✅ Found marker! Opening info card for:', markerObj.userData.data.title);
            found = true;
            showInfoCard(markerObj.userData.data, markerObj, event.clientX, event.clientY);
            break;
        }
    }

    if (!found) {
        console.log('❌ No marker found, closing info card');
        infoCard.classList.add('hidden');
    }
});

// Hover cursor effect
window.addEventListener('mousemove', (event) => {
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
    const intersects = raycaster.intersectObjects(earthGroup.children, true);

    let hovering = false;
    for (let i = 0; i < intersects.length; i++) {
        let obj = intersects[i].object;
        if (obj.parent && obj.parent.userData.isMarker) obj = obj.parent;

        if (obj.userData && obj.userData.isMarker) {
            hovering = true;
            break;
        }
    }

    // Change cursor
    document.body.style.cursor = hovering ? 'pointer' : 'default';
});

function showInfoCard(data, mesh, x, y) {
    selectedPin = mesh;
    document.getElementById('card-title').innerText = data.title;
    const imgEl = document.getElementById('card-img');

    // Debug: Check if image data exists
    console.log('Showing info card for:', data.title);
    console.log('Image data exists:', !!data.image);
    console.log('Image data length:', data.image ? data.image.length : 0);

    if (data.image && data.image.length > 0) {
        imgEl.src = data.image;
        imgEl.style.display = 'block';

        // Error handling
        imgEl.onerror = function () {
            console.error('Failed to load image');
            imgEl.style.display = 'none';
        };

        // Adaptive sizing
        imgEl.onload = function () {
            const aspectRatio = imgEl.naturalWidth / imgEl.naturalHeight;
            const maxWidth = 400;
            const maxHeight = 300;

            let width, height;
            if (aspectRatio > 1) {
                width = Math.min(maxWidth, imgEl.naturalWidth);
                height = width / aspectRatio;
            } else {
                height = Math.min(maxHeight, imgEl.naturalHeight);
                width = height * aspectRatio;
            }

            imgEl.style.width = width + 'px';
            imgEl.style.height = height + 'px';
            infoCard.style.width = (width + 30) + 'px';
        };
    } else {
        console.warn('No image data for this pin');
        imgEl.style.display = 'none';
    }

    document.getElementById('card-desc').innerText = data.desc;
    document.getElementById('card-date').innerText = `${data.date} • ${getCategoryName(data.category || 'general')}`;

    infoCard.style.left = Math.min(x + 20, window.innerWidth - 320) + 'px';
    infoCard.style.top = Math.min(y, window.innerHeight - 300) + 'px';
    infoCard.classList.remove('hidden');
}

function getCategoryName(category) {
    const names = {
        general: 'Genel',
        business: 'İş',
        event: 'Etkinlik',
        personal: 'Kişisel'
    };
    return names[category] || 'Genel';
}

document.getElementById('btn-delete-pin').addEventListener('click', () => {
    if (selectedPin) {
        earthGroup.remove(selectedPin);
        state.pins = state.pins.filter(p => p !== selectedPin.userData.data);
        saveData();
        updateStatistics();
        infoCard.classList.add('hidden');
        selectedPin = null;
        drawConnections();
    }
});

// --- UI LISTENERS ---

// Theme buttons
document.querySelectorAll('.btn-theme').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.btn-theme').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        applyTheme(e.target.getAttribute('data-theme'));
    });
});

// Search
document.getElementById('search-input').addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    filterPins();
    drawConnections();
});

// Category filters
document.querySelectorAll('.category-filter').forEach(checkbox => {
    checkbox.addEventListener('change', (e) => {
        const category = e.target.getAttribute('data-category');
        if (e.target.checked) {
            if (!state.activeCategories.includes(category)) {
                state.activeCategories.push(category);
            }
        } else {
            state.activeCategories = state.activeCategories.filter(c => c !== category);
        }
        filterPins();
        drawConnections();
    });
});

// Controls
document.getElementById('toggle-rotation').addEventListener('change', (e) => {
    controls.autoRotate = e.target.checked;
});


document.getElementById('toggle-connections').addEventListener('change', (e) => {
    state.showConnections = e.target.checked;
    drawConnections();
});

// Flight animation controls
document.getElementById('btn-start-flight').addEventListener('click', startFlightAnimation);
document.getElementById('btn-replay-flight').addEventListener('click', startFlightAnimation);

// Speed control
document.getElementById('flight-speed').addEventListener('input', (e) => {
    flightAnimation.speed = parseFloat(e.target.value);
    console.log('Flight speed:', flightAnimation.speed);
});

// Data management
document.getElementById('btn-export').addEventListener('click', exportData);

document.getElementById('btn-import').addEventListener('click', () => {
    document.getElementById('file-input').click();
});

document.getElementById('file-input').addEventListener('change', (e) => {
    if (e.target.files.length > 0) {
        importData(e.target.files[0]);
    }
});

document.getElementById('btn-clear').addEventListener('click', clearData);

// --- INIT ---
applyTheme('highres'); // Start with high resolution theme
loadData();

function animate() {
    requestAnimationFrame(animate);
    updateFlightAnimation(); // Update airplane position
    // Don't rotate earthGroup - it causes pin misplacement
    // earthGroup.rotation.y += 0.0002;
    controls.update();
    renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});
