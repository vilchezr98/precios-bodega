import { neon } from '@neondatabase/serverless';

export default async (req) => {
  const sql = neon(process.env.DATABASE_URL);
  const url = new URL(req.url);

  try {
    // 1. LISTAR PRODUCTOS desde vista_precios_bodega (GET)
    if (req.method === 'GET') {
      const rows = await sql`
        SELECT
          producto_id,
          producto,
          marca,
          categoria,
          unidad_medida,
          cantidad_equivalente,
          precio,
          precio_por_unidad,
          nota,
          actualizado_en
        FROM vista_precios_bodega
        ORDER BY categoria, producto, cantidad_equivalente
      `;
      return Response.json(rows);
    }

    // 2. AGREGAR PRODUCTO (POST)
    if (req.method === 'POST') {
      const { nombre, categoria, marca, nota, precios } = await req.json();

      // Asegurar categoría
      await sql`INSERT INTO categoria (nombre) VALUES (${categoria}) ON CONFLICT (nombre) DO NOTHING`;
      const [cat] = await sql`SELECT id FROM categoria WHERE nombre = ${categoria}`;

      // Asegurar marca
      const marcaFinal = (marca || 'Sin marca').trim();
      await sql`INSERT INTO marca (nombre) VALUES (${marcaFinal}) ON CONFLICT (nombre) DO NOTHING`;
      const [mar] = await sql`SELECT id FROM marca WHERE nombre = ${marcaFinal}`;

      // Crear producto
      const [prod] = await sql`
        INSERT INTO producto (categoria_id, marca_id, nombre, nota)
        VALUES (${cat.id}, ${mar.id}, ${nombre}, ${nota || null})
        RETURNING id
      `;

      // Insertar precios por unidad de medida
      for (const p of (precios || [])) {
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

    // 3. EDITAR PRODUCTO (PUT)
    if (req.method === 'PUT') {
      const { id, nombre, categoria, marca, nota, precios } = await req.json();

      await sql`INSERT INTO categoria (nombre) VALUES (${categoria}) ON CONFLICT (nombre) DO NOTHING`;
      const [cat] = await sql`SELECT id FROM categoria WHERE nombre = ${categoria}`;

      const marcaFinal = (marca || 'Sin marca').trim();
      await sql`INSERT INTO marca (nombre) VALUES (${marcaFinal}) ON CONFLICT (nombre) DO NOTHING`;
      const [mar] = await sql`SELECT id FROM marca WHERE nombre = ${marcaFinal}`;

      await sql`
        UPDATE producto
        SET nombre = ${nombre},
            categoria_id = ${cat.id},
            marca_id = ${mar.id},
            nota = ${nota || null},
            actualizado_en = CURRENT_TIMESTAMP
        WHERE id = ${id}
      `;

      await sql`DELETE FROM producto_precio WHERE producto_id = ${id}`;
      for (const p of (precios || [])) {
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

    // 4. ELIMINAR PRODUCTO (DELETE)
    if (req.method === 'DELETE') {
      const id = url.searchParams.get('id');
      await sql`DELETE FROM producto WHERE id = ${id}`;
      return Response.json({ ok: true });
    }

    return new Response('Método no permitido', { status: 405 });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
};