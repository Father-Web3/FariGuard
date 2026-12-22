"""Render the shipping popup in Firefox using only illustrative, offline tab data."""
from pathlib import Path
import base64
import shutil
import tempfile
from selenium import webdriver
from selenium.webdriver.firefox.options import Options
from selenium.webdriver.support.ui import WebDriverWait

MOCK = """
const browser={
  storage:{local:{get:async()=>({})}},
  tabs:{query:async()=>[{id:1}]},
  runtime:{sendMessage:async()=>({
    site:'news.example.com',family:'example.com',mode:'balanced',exact:false,
    blocked:24,popups:1,cleaned:1,count:91545,hidden:0,clean:true,types:[],rules:[],blocks:[],
    rows:[
      {host:'stats.example.org',key:'stats.example.org|script',type:'script',count:21,reason:'Ad or tracker domain',
        by:[{kind:'server',list:'HaGeZi Light',filter:'stats.example.org'}]},
      {host:'video.example.net',key:'video.example.net|media',type:'media',count:3,reason:'EasyList · filter',
        by:[{kind:'ads',list:'EasyList',filter:'/preroll/*$media'}]}
    ]
  })}
};
"""
with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    for name in ['popup.html','style.css','toolbar.svg','causes.js','popup.js']:
        shutil.copyfile(Path('extension')/name,root/name)
    # lang.js runs first, so the sample data goes in front of it.
    (root/'lang.js').write_text(MOCK+Path('extension/lang.js').read_text())
    opts=Options()
    opts.add_argument('-headless')
    opts.set_preference('layout.css.devPixelsPerPx','2.0')
    opts.set_preference('intl.accept_languages','en-US')
    with webdriver.Firefox(options=opts) as driver:
        driver.set_window_size(960,1200)
        driver.get((root/'popup.html').as_uri())
        WebDriverWait(driver,5).until(lambda d:d.find_element('id','domain').text=='news.example.com')
        for name in ['protect','repair']:
            driver.find_element('id',name).click()
            panel=driver.find_element('css selector','body.panel')
            assert driver.execute_script('return document.body.scrollWidth<=document.body.clientWidth')
            encoded=base64.b64encode(panel.screenshot_as_png).decode()
            for n in range(0,len(encoded),2048):
                print('POPUPPNG',name,n,encoded[n:n+2048])
