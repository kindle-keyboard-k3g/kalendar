"""
@file VerifyPreview
@purpose Check the planning preview in the sandbox renderer at the Kindle pixel dimensions.
@author Codex
@date 2026-12-19
@version 0.1.0
"""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent
EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
SCREEN = "#kindle-family-proof .screen"

def _capture_state(frame, columns, choice, photo, label):
    frame.locator(f'[data-columns="{columns}"]').click()
    frame.locator('#family-widget').select_option(str(choice))
    if frame.locator('.photo').first.is_visible() != (photo == 0):
        frame.locator('#family-photo').click()
    screen = frame.locator(SCREEN)
    dimensions = screen.bounding_box()
    assert abs(dimensions["width"]-600)<0.1 and abs(dimensions["height"]-800)<0.1
    details = frame.locator('.glass').evaluate('(g)=>[g.offsetLeft,g.offsetTop,g.offsetWidth,g.offsetHeight,g.scrollWidth,g.scrollHeight]')
    assert details[2:4] == details[4:6], details
    screen.screenshot(path=ROOT / f'{label}.png')
    return details

def _review_frame(page,frame):
    frame.locator('#kindle-family-proof').wait_for()
    print('images',frame.locator('.photo').evaluate_all('images=>images.map(image=>image.naturalWidth)'))
    for width in [736, 320]:
        page.set_viewport_size({'width':width,'height':1200})
        page.wait_for_timeout(290)
        frame.locator('#kindle-family-proof').screenshot(path=ROOT / f'view{width}.png')
        print('bounds',frame.locator('#kindle-family-proof').evaluate('root=>[root.scrollWidth,root.clientWidth]'))
    page.set_viewport_size({'width':1280,'height':1200})
    frame.locator('#kindle-family-proof .layout').evaluate("node=>node.style.gridTemplateColumns='620px 280px'")
    frame.locator('#kindle-family-proof .stage').evaluate("node=>node.style.width='620px'")
    for columns,choice,photo,label in [(4,2,0,'medio'),(3,2,0,'amplo'),(6,2,0,'pequeno'),(4,1,0,'tempo'),(4,3,0,'aniversario'),(4,4,1,'panorama'),(4,0,0,'livre'),(3,4,1,'grande')]:
        print(label,_capture_state(frame,columns,choice,photo,label))
    frame.locator('#family-region').check()
    assert frame.locator('.paint').is_visible()
    frame.locator('#family-region').uncheck()
    frame.locator('#family-widget').select_option('0')
    frame.locator('#bubble-time').select_option('1')
    frame.locator('#photo-time').select_option('10')
    frame.locator('#family-show').click()
    page.wait_for_timeout(1220)
    assert frame.locator('#family-widget').input_value()=='1'
    assert frame.locator('.photo').last.is_visible()
    frame.locator('#family-show').click()
    print('slideshow, manual controls, and region OK')

def _verify(runtime):
    browser = runtime.chromium.launch(executable_path=EDGE,headless=True)
    try:
        page = browser.new_page(viewport={'width':736,'height':1200},device_scale_factor=1)
        page.on('pageerror',lambda problem: print('ERROR',problem))
        page.goto((ROOT / 'Teste.html').as_uri(),wait_until='load')
        _review_frame(page,page.frame_locator('iframe').first)
    finally:
        browser.close()

with sync_playwright() as runtime:
    _verify(runtime)
