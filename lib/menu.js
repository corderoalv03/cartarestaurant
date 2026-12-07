// Edita aquí tu carta. La imagen de cada plato va en public/img/platos/<id>.jpg
const img = (id) => `/img/platos/${id}.jpg`;

module.exports = {
  restaurante: {
    nombre: process.env.RESTAURANT_NAME || 'LA10',
    yappyNumero: process.env.YAPPY_NUMERO || '6000-0000',
    yappyNombre: process.env.YAPPY_NOMBRE || 'Tu Restaurante'
  },

  // Los menús que ve el cliente. Cambia los títulos como quieras (el id lo usa cada plato en "menu").
  menus: [
    { id: 'fuertes', nombre: 'Platos fuertes' },
    { id: 'livianos', nombre: 'Platos livianos' },
    { id: 'postres', nombre: 'Postres' },
    { id: 'bebidas', nombre: 'Bebidas' }
  ],

  // categoria = etiqueta dentro del menú; la web la usa (junto con los ingredientes) para sugerir reemplazos.
  platos: [
    { id: 'sancocho', menu: 'fuertes', nombre: 'Sancocho', categoria: 'Sopas', precio: 6.5, descripcion: 'Gallina de campo, ñame, yuca y culantro.', ingredientes: ['Gallina de campo', 'Ñame', 'Yuca', 'Otoe', 'Culantro', 'Maíz'] },
    { id: 'arroz-con-pollo', menu: 'fuertes', nombre: 'Arroz con pollo', categoria: 'Platos fuertes', precio: 8.5, descripcion: 'Arroz amarillo con pollo, vegetales y petipuás.', ingredientes: ['Arroz', 'Pollo', 'Zanahoria', 'Petipuás', 'Pimentón', 'Culantro'] },
    { id: 'ropa-vieja', menu: 'fuertes', nombre: 'Ropa vieja', categoria: 'Platos fuertes', precio: 9.5, descripcion: 'Carne deshilachada en salsa criolla con arroz y plátano maduro.', ingredientes: ['Carne de res', 'Cebolla', 'Pimentón', 'Tomate', 'Arroz', 'Plátano maduro'] },
    { id: 'corvina-frita', menu: 'fuertes', nombre: 'Corvina frita', categoria: 'Pescados', precio: 12, descripcion: 'Corvina entera con patacones y ensalada.', ingredientes: ['Corvina', 'Patacones', 'Ensalada', 'Limón'] },
    { id: 'tamal', menu: 'fuertes', nombre: 'Tamal de olla', categoria: 'Platos fuertes', precio: 5, descripcion: 'Masa de maíz con pollo, aceitunas y alcaparras.', ingredientes: ['Maíz', 'Pollo', 'Aceitunas', 'Alcaparras', 'Pasas', 'Hoja de plátano'] },
    { id: 'bistec-picado', menu: 'fuertes', nombre: 'Bistec picado', categoria: 'Platos fuertes', precio: 9, descripcion: 'Res en salsa con arroz blanco y frijoles.', ingredientes: ['Res', 'Cebolla', 'Tomate', 'Arroz blanco', 'Frijoles'] },
    { id: 'arroz-coco', menu: 'fuertes', nombre: 'Arroz con coco y camarones', categoria: 'Pescados', precio: 13, descripcion: 'Arroz en leche de coco con camarones salteados.', ingredientes: ['Arroz', 'Leche de coco', 'Camarones', 'Ajo', 'Culantro'] },

    { id: 'ceviche', menu: 'livianos', nombre: 'Ceviche panameño', categoria: 'Entradas', precio: 7, descripcion: 'Corvina curada en limón, cebolla morada y ají chombo.', ingredientes: ['Corvina', 'Limón', 'Cebolla morada', 'Ají chombo', 'Culantro'] },
    { id: 'ensalada-pollo', menu: 'livianos', nombre: 'Ensalada de pollo y aguacate', categoria: 'Ensaladas', precio: 6.5, descripcion: 'Lechuga fresca, pollo desmenuzado, aguacate y tomate.', ingredientes: ['Lechuga', 'Pollo', 'Aguacate', 'Tomate', 'Limón'] },
    { id: 'patacones', menu: 'livianos', nombre: 'Patacones', categoria: 'Entradas', precio: 4.5, descripcion: 'Plátano verde frito con salsa de ajo.', ingredientes: ['Plátano verde', 'Salsa de ajo', 'Sal'] },
    { id: 'carimanolas', menu: 'livianos', nombre: 'Carimañolas', categoria: 'Entradas', precio: 3, descripcion: 'Yuca rellena de carne, frita al momento.', ingredientes: ['Yuca', 'Carne molida', 'Cebolla', 'Culantro'] },
    { id: 'hojaldras', menu: 'livianos', nombre: 'Hojaldras', categoria: 'Desayunos', precio: 3.5, descripcion: 'Masa frita crujiente con queso blanco.', ingredientes: ['Harina', 'Queso blanco', 'Azúcar'] },

    { id: 'tres-leches', menu: 'postres', nombre: 'Tres leches', categoria: 'Postres', precio: 4, descripcion: 'Bizcocho húmedo con crema batida.', ingredientes: ['Bizcocho', 'Leche', 'Crema batida', 'Canela'] },
    { id: 'flan', menu: 'postres', nombre: 'Flan de caramelo', categoria: 'Postres', precio: 3.5, descripcion: 'Flan cremoso con caramelo casero.', ingredientes: ['Leche', 'Huevo', 'Caramelo', 'Vainilla'] },

    { id: 'limonada', menu: 'bebidas', nombre: 'Limonada', categoria: 'Frías', precio: 2.5, descripcion: 'Limón natural, hielo y un toque de azúcar.', ingredientes: ['Limón', 'Agua', 'Azúcar', 'Hielo'] },
    { id: 'chicha', menu: 'bebidas', nombre: 'Chicha de maíz', categoria: 'Frías', precio: 2.5, descripcion: 'Bebida tradicional de maíz con canela.', ingredientes: ['Maíz', 'Canela', 'Azúcar', 'Leche'] },
    { id: 'maracuya', menu: 'bebidas', nombre: 'Jugo de maracuyá', categoria: 'Frías', precio: 3, descripcion: 'Maracuyá natural, bien frío.', ingredientes: ['Maracuyá', 'Agua', 'Azúcar', 'Hielo'] },
    { id: 'cafe', menu: 'bebidas', nombre: 'Café', categoria: 'Calientes', precio: 1.75, descripcion: 'Café de altura recién colado.', ingredientes: ['Café', 'Agua'] }
  ].map((p) => ({ ...p, imagen: img(p.id) }))
};
