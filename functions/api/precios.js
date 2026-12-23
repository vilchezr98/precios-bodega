import { neon } from '@neondatabase/serverless';

function normalizarPrecios(body) {
  if (Array.isArray(body.precios) && body.precios.length > 0) {
    return body.precios;
  }

  const lista = [];
  if (body.precio_unidad !== undefined && body.precio_unidad !== null && body.precio_unidad !== '') {
    lista.push({
      unidad_medida: 'Unidad',
      cantidad_equivalente: 1,
      precio: Number(body.precio_unidad)
    });
  }

  if (body.precio_mayor !== undefined && body.precio_mayor !== null && body.precio_mayor !== '') {
    lista.push({
      unidad_medida: (body.detalle_mayor || 'Por mayor').trim(),
      cantidad_equivalente: Number(body.cantidad_mayor) || 1,
      precio: Number(body.precio_mayor)
    });
  }

  return lista;
}

export async function onRequest(context) {
  const { request, env } = context;
  const sql = neon(env.DATABASE_URL);
  const url = new URL(request.url);

  try {
    // 1. LISTAR (GET)
    if (request.method === 'GET') {
      const rows = await sql`
        SELECT producto_id, producto, marca, categoria, unidad_medida,
               cantidad_equivalente, precio, precio_por_unidad, nota, actualizado_en
        FROM vista_precios_bodega
        ORDER BY categoria, producto, cantidad_equivalente
      `;
      return Response.json(rows);
    }

    // 2. AGREGAR (POST)
    if (request.method === 'POST') {
      const body = await request.json();
      const { nombre, categoria, marca, nota } = body;
      const precios = normalizarPrecios(body);

      if (!precios.length) {
        return Response.json({ error: 'Debes indicar al menos un precio.' }, { status: 400 });
      }

      await sql`INSERT INTO categoria (nombre) VALUES (${categoria}) ON CONFLICT (nombre) DO NOTHING`;
      const [cat] = await sql`SELECT id FROM categoria WHERE nombre = ${categoria}`;

      const marcaFinal = (marca || 'Sin marca').trim();
      await sql`INSERT INTO marca (nombre) VALUES (${marcaFinal}) ON CONFLICT (nombre) DO NOTHING`;
      const [mar] = await sql`SELECT id FROM marca WHERE nombre = ${marcaFinal}`;

      const [prod] = await sql`
        INSERT INTO producto (categoria_id, marca_id, nombre, nota)
        VALUES (${cat.id}, ${mar.id}, ${nombre}, ${nota || null}) RETURNING id
      `;

      for (const p of precios) {
        await sql`
          INSERT INTO unidad_medida (nombre, cantidad_equivalente)
          VALUES (${p.unidad_medida}, ${p.cantidad_equivalente || 1})
          ON CONFLICT (nombre) DO NOTHING
        `;
        const [uni] = await sql`SELECT id FROM unidad_medida WHERE nombre = ${p.unidad_medida}`;
        await sql`
          INSERT INTO producto_precio (producto_id, unidad_medida_id, precio)
          VALUES (${prod.id}, ${uni.id}, ${p.precio})
          ON CONFLICT (producto_id, unidad_medida_id)
          DO UPDATE SET precio = EXCLUDED.precio, actualizado_en = CURRENT_TIMESTAMP
        `;
      }

      return Response.json({ id: prod.id, ok: true }, { status: 201 });
    }

    // 3. EDITAR (PUT)
    if (request.method === 'PUT') {
      const body = await request.json();
      const { id, nombre, categoria, marca, nota } = body;
      const precios = normalizarPrecios(body);

      await sql`INSERT INTO categoria (nombre) VALUES (${categoria}) ON CONFLICT (nombre) DO NOTHING`;
      const [cat] = await sql`SELECT id FROM categoria WHERE nombre = ${categoria}`;

      const marcaFinal = (marca || 'Sin marca').trim();
      await sql`INSERT INTO marca (nombre) VALUES (${marcaFinal}) ON CONFLICT (nombre) DO NOTHING`;
      const [mar] = await sql`SELECT id FROM marca WHERE nombre = ${marcaFinal}`;

      await sql`
        UPDATE producto SET nombre = ${nombre}, categoria_id = ${cat.id},
        marca_id = ${mar.id}, nota = ${nota || null}, actualizado_en = CURRENT_TIMESTAMP
        WHERE id = ${id}
      `;

      await sql`DELETE FROM producto_precio WHERE producto_id = ${id}`;

      for (const p of precios) {
        await sql`
          INSERT INTO unidad_medida (nombre, cantidad_equivalente)
          VALUES (${p.unidad_medida}, ${p.cantidad_equivalente || 1})
          ON CONFLICT (nombre) DO NOTHING
        `;
        const [uni] = await sql`SELECT id FROM unidad_medida WHERE nombre = ${p.unidad_medida}`;
        await sql`
          INSERT INTO producto_precio (producto_id, unidad_medida_id, precio)
          VALUES (${id}, ${uni.id}, ${p.precio})
        `;
      }

      return Response.json({ id, ok: true });
    }

    // 4. ELIMINAR (DELETE)
    if (request.method === 'DELETE') {
      const id = url.searchParams.get('id');
      await sql`DELETE FROM producto WHERE id = ${id}`;
      return Response.json({ ok: true });
    }

    return new Response('Método no permitido', { status: 405 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}
