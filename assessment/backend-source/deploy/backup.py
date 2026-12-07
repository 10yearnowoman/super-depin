"""Create consistent SQLite snapshot; backups contain personal data, encrypt before offsite transfer."""
import os,sqlite3,datetime,tarfile,pathlib,sys
from io import BytesIO
root=pathlib.Path(os.getenv('DEPIN_DATA_DIR','/data'));bak=root/'backups';bak.mkdir(exist_ok=True)
name='depin-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
with sqlite3.connect(root/'assessment.sqlite3') as source,sqlite3.connect(bak/(name+'.sqlite3')) as target:
    source.backup(target)
print('Snapshot made at',bak/(name+'.sqlite3'))
