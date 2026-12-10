## Uso  
### ndvi  
```python  
# ndvi(0.8, 0.2) = 0.6000000000000001  
# print(ndvi(0.8, 0.2))  # 0.6000000000000001  
```  
### clasificar_ndvi  
```python  
# clasificar_ndvi(0.35) = "vegetacion_baja"  
# print(clasificar_ndvi(0.35))  # vegetacion_baja  
```  
```python  
# clasificar_ndvi(-0.1) = "agua"  
# print(clasificar_ndvi(-0.1))  # agua  
```  
### area_ha  
```python  
# area_ha(2500, 10) = 25.0  
# print(area_ha(2500, 10))  # 25.0  
```  
```python  
# area_ha(1, 0) -> ValueError("pixeles >= 0 y resolucion_m > 0")  
# print(area_ha(1, 0))  # ValueError: pixeles >= 0 y resolucion_m > 0  
```  
```python  
# media_recortada([1,2,3,4,5,6,7,8,9,100], 0.1) = 5.5  
# print(media_recortada([1,2,3,4,5,6,7,8,9,100], 0.1))  # 5.5  
```