import pytest
from indices import ndvi, clasificar_ndvi, area_ha, media_recortada

def test_ndvi():
    assert ndvi(1, 0.5) == pytest.approx(0.3333333333333333)
    assert ndvi(10, 20) == pytest.approx(-0.3333333333333333)
    assert ndvi(0, 0) == pytest.approx(0.0)
    assert ndvi(0.8, 0.2) == pytest.approx(0.6000000000000001)

def test_clasificar_ndvi():
    assert clasificar_ndvi(-0.1) == "agua"
    assert clasificar_ndvi(0) == "suelo"
    assert clasificar_ndvi(0.199) == "suelo"
    assert clasificar_ndvi(0.2) == "vegetacion_baja"
    assert clasificar_ndvi(0.499) == "vegetacion_baja"
    assert clasificar_ndvi(0.5) == "vegetacion_densa"

def test_area_ha():
    assert area_ha(1, 10) == pytest.approx(0.01)
    assert area_ha(100, 10) == pytest.approx(1.0)
    assert area_ha(1, 1) == pytest.approx(0.0001)
    assert area_ha(2500, 10) == pytest.approx(25.0)
    with pytest.raises(ValueError):
        area_ha(-1, 10)
    with pytest.raises(ValueError):
        area_ha(1, 0)
    with pytest.raises(ValueError):
        area_ha(1, -1)

def test_media_recortada():
    assert media_recortada([1,2,3,4,5]) == pytest.approx(3.0)
    assert media_recortada(list(range(1,11)), 0.2) == pytest.approx(5.5)
    assert media_recortada([1,2,3,4,5,6,7,8,9,100], 0.1) == pytest.approx(5.5)
    assert media_recortada([3,1,4,2], 0.25) == pytest.approx(2.5)
    assert media_recortada([5], 0) == pytest.approx(5.0)
    with pytest.raises(ValueError):
        media_recortada([])
    with pytest.raises(ValueError):
        media_recortada([1,2,3], 0.5)
    with pytest.raises(ValueError):
        media_recortada([1,2,3], -0.1)
