pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

const dropZone = document.getElementById('dropZone');
const pdfInput = document.getElementById('pdfInput');
const statusMessage = document.getElementById('statusMessage');
const resultSection = document.getElementById('resultSection');
const tableBody = document.getElementById('tableBody');
const rowCount = document.getElementById('rowCount');
const downloadBtn = document.getElementById('downloadBtn');

let productosBase = JSON.parse(localStorage.getItem('productosBase')) || [];
let productosComparados = []; 
let modoComparacion = false;

// Crear botón dinámico de reinicio/actualización de lista base
let resetBtn = document.getElementById('resetBtn');
if (!resetBtn) {
    resetBtn = document.createElement('button');
    resetBtn.id = 'resetBtn';
    resetBtn.innerText = '🔄 Borrar/Actualizar Lista Predeterminada';
    resetBtn.style.cssText = 'margin-left: 15px; padding: 6px 12px; background: #e74c3c; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; display: none;';
    statusMessage.parentNode.insertBefore(resetBtn, statusMessage.nextSibling);
    
    resetBtn.addEventListener('click', () => {
        localStorage.removeItem('productosBase'); 
        productosBase = [];
        productosComparados = [];
        modoComparacion = false;
        resetBtn.style.display = 'none';
        actualizarEncabezados(false);
        resultSection.classList.add('hidden');
        showStatus(' Lista predeterminada eliminada. Sube el nuevo PDF para establecerlo como Base Permanente.', 'info');
    });
}

window.addEventListener('DOMContentLoaded', () => {
    if (productosBase.length > 0) {
        modoComparacion = false;
        actualizarEncabezados(false);
        renderizarTablaNormal(productosBase);
        resetBtn.style.display = 'inline-block';
        showStatus(` Lista Base cargada automáticamente desde memoria (${productosBase.length} art.). ¡Sube un PDF para comparar precios!`, 'success');
        resultSection.classList.remove('hidden');
    } else {
        showStatus(' No hay una lista predeterminada guardada. Sube tu primer PDF para guardarlo permanentemente.', 'info');
    }
});

dropZone.addEventListener('click', () => pdfInput.click());

pdfInput.addEventListener('change', (e) => {
    if (e.target.files.length > 0) procesarArchivo(e.target.files[0]);
});

dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drop-zone--over');
});

['dragleave', 'dragend'].forEach(type => {
    dropZone.addEventListener(type, () => dropZone.classList.remove('drop-zone--over'));
});

dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drop-zone--over');
    if (e.dataTransfer.files.length > 0) {
        pdfInput.files = e.dataTransfer.files;
        procesarArchivo(e.dataTransfer.files[0]);
    }
});

function showStatus(text, type) {
    statusMessage.innerText = text;
    statusMessage.className = `status-message ${type}`;
}

function actualizarEncabezados(comparacionActiva) {
    const table = tableBody.closest('table');
    if (!table) return;
    let thead = table.querySelector('thead tr');
    if (!thead) return;
    
    if (comparacionActiva) {
        thead.innerHTML = `
            <th>Categoría</th>
            <th>ID Artículo</th>
            <th>Descripción / Producto</th>
            <th>Unidad</th>
            <th>Precio Nuestro ($)</th>
            <th>Precio Competencia ($)</th>
        `;
    } else {
        thead.innerHTML = `
            <th>Categoría</th>
            <th>ID Artículo</th>
            <th>Descripción / Producto</th>
            <th>Código EAN</th>
            <th>Unidad</th>
            <th>Precio Unitario ($)</th>
        `;
    }
}

async function procesarArchivo(file) {
    if (file.type !== 'application/pdf') {
        showStatus('❌ Por favor, sube únicamente archivos en formato PDF.', 'error');
        return;
    }

    showStatus('⏳ Leyendo y extrayendo filas del PDF... Espera un momento.', 'info');
    resultSection.classList.add('hidden');

    const reader = new FileReader();
    reader.onload = async function (e) {
        try {
            const arrayBuffer = e.target.result;
            const textoPlanoCompleto = await extraerTextoDePDF(arrayBuffer);
            const productosLeidos = procesarPdfPrecios(textoPlanoCompleto);

            if (productosLeidos.length === 0) {
                showStatus('No se detectaron artículos válidos en este PDF.', 'error');
                return;
            }

            if (productosBase.length === 0) {
                productosBase = productosLeidos;
                localStorage.setItem('productosBase', JSON.stringify(productosBase));
                
                modoComparacion = false;
                actualizarEncabezados(false);
                renderizarTablaNormal(productosBase);
                resetBtn.style.display = 'inline-block';
                showStatus(`¡Éxito! Guardados ${productosBase.length} artículos como tu Lista Predeterminada. Ahora ya puedes subir PDFs de competencia.`, 'success');
                resultSection.classList.remove('hidden');
            } else {
                modoComparacion = true;
                showStatus('Comparando descripciones y buscando artículos equivalentes...', 'info');
                
                productosComparados = compararListasPrecios(productosBase, productosLeidos);
                actualizarEncabezados(true);
                renderizarTablaComparativa(productosComparados);

                if (productosComparados.length > 0) {
                    showStatus(`¡Cruce listo! Mostrando ${productosComparados.length} productos que coinciden exactamente.`, 'success');
                    resultSection.classList.remove('hidden');
                } else {
                    showStatus('No se encontraron productos similares entre tu lista predeterminada y este PDF.', 'error');
                }
            }
        } catch (error) {
            console.error(error);
            showStatus('Error al procesar la estructura interna del PDF.', 'error');
        }
    };
    reader.readAsArrayBuffer(file);
}

async function extraerTextoDePDF(arrayBuffer) {
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let textoTotal = "";

    for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const items = textContent.items;

        items.sort((a, b) => {
            if (Math.abs(a.transform[5] - b.transform[5]) < 5) {
                return a.transform[4] - b.transform[4];
            }
            return b.transform[5] - a.transform[5];
        });

        let ultimoY = null;
        let textoPagina = "";

        for (const item of items) {
            if (ultimoY !== null && Math.abs(item.transform[5] - ultimoY) > 5) {
                textoPagina += "\n";
            } else if (ultimoY !== null) {
                textoPagina += " ";
            }
            textoPagina += item.str;
            ultimoY = item.transform[5];
        }
        textoTotal += textoPagina + "\n";
    }
    return textoTotal;
}

function procesarPdfPrecios(textoCompleto) {
    const lineas = textoCompleto.split('\n');
    const productos = [];
    let productoActual = null;
    let categoriaActual = "GENERAL";

    for (let i = 0; i < lineas.length; i++) {
        let linea = lineas[i].trim();
        if (!linea) continue;

        const matchCatFrontoy = linea.match(/^(\d{4})\s+([A-ZÁÉÍÓÚÑ\s\-\.\/]+)$/);
        if (matchCatFrontoy) {
            const posibleCat = matchCatFrontoy[2].trim();
            if (posibleCat !== "ARTICULO" && posibleCat !== "EAN" && posibleCat !== "GENERAL") {
                categoriaActual = posibleCat;
                continue;
            }
        }

        if (linea.includes("Vigencia") || linea.includes("Vendedor:") || linea.includes("Fecha de emision") || linea.includes("Página") || linea.includes("Listas de Precio")) {
            continue;
        }

        let lineaEvaluada = linea.replace(/^"/, '').trim();
        let matchUlisol = lineaEvaluada.match(/^(\d+-\d+)\b/); 
        let matchFrontoy = lineaEvaluada.match(/^(\d{6}|\d{9})\b/); 

        if (matchUlisol || matchFrontoy) {
            if (productoActual) {
                const completado = estructurarBloqueProducto(productoActual, categoriaActual);
                if (completado) productos.push(completado);
            }

            if (matchUlisol) {
                let id = matchUlisol[1];
                productoActual = { tipo: "ULISOL", id: id, textoAcumulado: lineaEvaluada.substring(id.length).trim() };
            } else {
                let id = matchFrontoy[1];
                productoActual = { tipo: "FRONTOY", id: id, textoAcumulado: lineaEvaluada.substring(id.length).trim() };
            }
        } else {
            if (productoActual) productoActual.textoAcumulado += " " + linea;
        }
    }

    if (productoActual) {
        const completado = estructurarBloqueProducto(productoActual, categoriaActual);
        if (completado) productos.push(completado);
    }

    return productos;
}

function estructurarBloqueProducto(prod, categoriaDefecto) {
    let text = prod.textoAcumulado;

    if (prod.tipo === "ULISOL") {
        text = text.replace(/[",]/g, ' ').replace(/\s+/g, ' ').trim();
        const tokens = text.split(' ');
        if (tokens.length < 2) return null;

        let precioRaw = tokens[tokens.length - 1];
        let empaqueRaw = tokens[tokens.length - 2];
        let precio = parseFloat(precioRaw);

        if (isNaN(precio)) {
            const matchPrecioSuelto = text.match(/(\d+\.\d{2})\s*$/);
            if (matchPrecioSuelto) {
                precio = parseFloat(matchPrecioSuelto[1]);
                text = text.replace(matchPrecioSuelto[0], '').trim();
                const nuevosTokens = text.split(' ');
                empaqueRaw = nuevosTokens[nuevosTokens.length - 1] || "1";
            } else { precio = 0; }
        }

        let descripcion = tokens.slice(0, tokens.length - 2).join(' ').trim();
        if (descripcion.toLowerCase().includes("descripcion") || descripcion.toLowerCase().includes("p.unitario")) return null;

        return {
            categoria: "ULISOL S.A.",
            id: prod.id,
            descripcion: descripcion || "Producto sin descripción",
            ean: "-",
            unidad: (empaqueRaw || "1") + " u.",
            precio: precio
        };

    } else if (prod.tipo === "FRONTOY") {
        let precio = 0;
        let ean = "-";
        let unidad = "uni";
        let descripcion = text;

        const matchEan = text.match(/\d{13}/);
        if (matchEan) {
            ean = matchEan[0];
            descripcion = descripcion.replace(ean, "");
        }

        const matchPrecio = descripcion.match(/(\d+\.\d{2})\b\.?/);
        if (matchPrecio) {
            precio = parseFloat(matchPrecio[1]);
            descripcion = descripcion.replace(matchPrecio[0], "");
        }

        if (text.toLowerCase().includes("uni")) {
            unidad = "uni";
            descripcion = descripcion.replace(/uninull/i, "").replace(/\buni\b/i, "").replace(/uni\d{13}/i, "");
        }

        descripcion = descripcion.replace(/["',]/g, '').replace(/^[\s\-\|\_]+|[\s\-\|\_]+$/g, "").replace(/\s+/g, " ").trim();
        if (descripcion.toLowerCase().includes("articulo") || descripcion.toLowerCase().includes("general fronto")) return null;

        return {
            categoria: categoriaDefecto,
            id: prod.id,
            descripcion: descripcion || "Producto sin descripción",
            ean: ean,
            unidad: unidad,
            precio: precio
        };
    }
    return null;
}

function compararListasPrecios(listaBase, listaComp) {
    let cruceResultados = [];

    for (let pBase of listaBase) {
        let mejorCoincidencia = null;
        let maxSimilitud = 0.58; 

        for (let pComp of listaComp) {
            let similitud = calcularPorcentajeSimilitud(pBase.descripcion, pComp.descripcion);
            if (similitud > maxSimilitud) {
                maxSimilitud = similitud;
                mejorCoincidencia = pComp;
            }
        }

        if (mejorCoincidencia) {
            cruceResultados.push({
                categoria: pBase.categoria,
                id: pBase.id,
                descripcion: pBase.descripcion,
                unidad: pBase.unidad,
                precioBase: pBase.precio,
                precioCompetencia: mejorCoincidencia.precio
            });
        }
    }
    return cruceResultados;
}

function tokenizarYLimpiar(texto) {
    let t = texto.toLowerCase()
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "") 
        .replace(/[^a-z0-9\s]/g, "") 
        .replace(/\blt\b/g, "l")    
        .replace(/\bgr\b/g, "g");   
    
    return t.split(/\s+/).filter(w => w.length > 1 && !["de", "con", "para", "por", "un", "una", "la", "el"].includes(w));
}

function calcularPorcentajeSimilitud(desc1, desc2) {
    const t1 = tokenizarYLimpiar(desc1);
    const t2 = tokenizarYLimpiar(desc2);
    if (t1.length === 0 || t2.length === 0) return 0;

    const interseccion = t1.filter(word => t2.includes(word));

    const numeros1 = t1.filter(word => /\d/.test(word));
    const numeros2 = t2.filter(word => /\d/.test(word));
    if (numeros1.length > 0 && numeros2.length > 0) {
        const numComunes = numeros1.filter(n => numeros2.includes(n));
        if (numComunes.length === 0) return 0; // Filtra si los pesos o milimetrajes son diferentes
    }

    return interseccion.length / Math.max(t1.length, t2.length);
}

function renderizarTablaNormal(datos) {
    tableBody.innerHTML = "";
    rowCount.innerText = datos.length;

    datos.forEach(p => {
        const row = document.createElement('tr');
        row.innerHTML = `
            <td><strong>${p.categoria}</strong></td>
            <td><code>${p.id}</code></td>
            <td>${p.descripcion}</td>
            <td><span style="color:#aaa;">${p.ean}</span></td>
            <td>${p.unidad}</td>
            <td>$ ${p.precio.toFixed(2)}</td>
        `;
        tableBody.appendChild(row);
    });
}

function renderizarTablaComparativa(datos) {
    tableBody.innerHTML = "";
    rowCount.innerText = datos.length;

    datos.forEach(p => {
        const row = document.createElement('tr');
        const colorPrecio = p.precioBase > p.precioCompetencia ? '#e74c3c' : '#2ecc71';
        
        row.innerHTML = `
            <td><strong>${p.categoria}</strong></td>
            <td><code>${p.id}</code></td>
            <td>${p.descripcion}</td>
            <td>${p.unidad}</td>
            <td style="font-weight: bold;">$ ${p.precioBase.toFixed(2)}</td>
            <td style="font-weight: bold; color: ${colorPrecio};">$ ${p.precioCompetencia.toFixed(2)}</td>
        `;
        tableBody.appendChild(row);
    });
}

downloadBtn.addEventListener('click', () => {
    const libro = XLSX.utils.book_new();
    let hoja;

    if (modoComparacion) {
        if (productosComparados.length === 0) return;
        const datosMapeados = productosComparados.map(p => ({
            "Categoría": p.categoria,
            "ID Artículo": p.id,
            "Descripción / Producto": p.descripcion,
            "Unidad": p.unidad,
            "Precio Nuestro ($)": p.precioBase,
            "Precio Competencia ($)": p.precioCompetencia,
            "Diferencia ($)": parseFloat((p.precioBase - p.precioCompetencia).toFixed(2))
        }));
        hoja = XLSX.utils.json_to_sheet(datosMapeados);
        hoja['!cols'] = [{ wch: 22 }, { wch: 14 }, { wch: 45 }, { wch: 10 }, { wch: 15 }, { wch: 18 }, { wch: 15 }];
        XLSX.utils.book_append_sheet(libro, hoja, "Comparación Competencia");
        XLSX.writeFile(libro, "comparativa_precios.xlsx");
    } else {
        if (productosBase.length === 0) return;
        const datosMapeados = productosBase.map(p => ({
            "Categoría": p.categoria,
            "ID Artículo": p.id,
            "Descripción / Producto": p.descripcion,
            "Código EAN": p.ean,
            "Unidad": p.unidad,
            "Precio Unitario ($)": p.precio
        }));
        hoja = XLSX.utils.json_to_sheet(datosMapeados);
        hoja['!cols'] = [{ wch: 22 }, { wch: 14 }, { wch: 45 }, { wch: 15 }, { wch: 10 }, { wch: 15 }];
        XLSX.utils.book_append_sheet(libro, hoja, "Lista Predeterminada");
        XLSX.writeFile(libro, "lista_base_predeterminada.xlsx");
    }
});