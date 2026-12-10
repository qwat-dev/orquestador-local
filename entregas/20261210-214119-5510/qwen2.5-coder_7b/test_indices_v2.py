import pytest
from indices import *

def test_ndvi():
    assert ndvi(1, 0) == 1.0
    assert ndvi(0, 1) == -1.0
    assert ndvi(0, 0) == 0.0
    assert ndvi(0.5, 0.5) == 0.0
    assert ndvi(1, 0.5) == pytest.approx(1.0 / 1.5)
    assert ndvi(0.5, 1) == pytest.approx(-1.0 / 1.5)

def test_clasificar_ndvi():
    assert clasificar_ndvi(-1) == "agua"
    assert clasificar_ndvi(-0.1) == "agua"
    assert clasificar_ndvi(0) == "suelo"
    assert clasificar_ndvi(0.199) == "suelo"
    assert clasificar_ndvi(0.2) == "vegetacion_baja"
    assert clasificar_ndvi(0.499) == "vegetacion_baja"
    assert clasificar_ndvi(0.5) == "vegetacion_densa"
    assert clasificar_ndvi(1) == "vegetacion_densa"

def test_area_ha():
    assert area_ha(1, 10) == pytest.approx(0.01)
    assert area_ha(100, 10) == pytest.approx(1.0)
    assert area_ha(1, 1) == pytest.approx(0.01)
    assert area_ha(100, 0.1) == pytest.approx(1.0)

def test_area_ha_exceptions():
    with pytest.raises(ValueError):
        area_ha(-1, 10)
    with pytest.raises(ValueError):
        area_ha(1, 0)
    with pytest.raises(ValueError):
        area_ha(1, -1)

def test_media_recortada():
    assert media_recortada([1, 2, 3, 4, 5]) == 3.0
    assert media_recortada([1, 2, 3, 4, 5], 0.2) == 3.0
    assert media_recortada([1, 2, 3, 4, 5], 0) == 3.0
    assert media_recortada([1, 2, 3, 4, 5], 0.4) == 3.0
    assert media_recortada([10, 20, 30, 40, 50], 0.2) == 30.0
    assert media_recortada([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.2) == 6.0

def test_media_recortada_exceptions():
    with pytest.raises(ValueError):
        media_recortada([])
    with pytest.raises(ValueError):
        media_recortada([1, 2, 3], 0.5)
    with pytest.raises(ValueError):
        media_recortada([1, 2, 3], -1)
    with pytest.raises(ValueError):
        media_recortada([1, 2, 3], 1)
