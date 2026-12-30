# Cartografía operativa

Las altas de comunidades, ONG y brigadas cubren los **25 departamentos, 196 provincias y 1,890 distritos del Perú**. Los códigos administrativos (UBIGEO) y los límites distritales proceden del catálogo oficial INEI IDE 2023. Las geometrías distritales de los 25 departamentos se conservan comprimidas por departamento (`districts-01.json.gz` a `districts-25.json.gz`) con simplificación ligera (`~44 m`) para operar con bajo consumo de RAM y redes lentas, permitiendo orientar el mapa y validar si un punto queda dentro del territorio peruano y del distrito seleccionado. Los registros existentes conservan su código administrativo y su ubicación confirmada.

La comunidad confirma el destino y la ONG el origen de acopio. Brigada verifica la transitabilidad antes del retiro. Cuando se configura `RETO21_ROUTING_URL`, la aplicación puede consultar recorridos a partir de los puntos registrados. Una ruta calculada es una referencia. La comprobación de campo sigue a cargo de Brigada.

Las geometrías de los 25 departamentos están incluidas en el checkout (`apps/api/src/data/peru/`). El mapa base conserva la atribución del proveedor configurado. Las fuentes y capturas históricas se consultan en la [revisión archivada](https://github.com/Sergio-S-A/Alivia/tree/12fad270ca5fa28282bbe254af5d688bbecc1a71/docs/geography).
