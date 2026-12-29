- add python using [wasmer-python](https://github.com/wasmerio/wasmer-python)
- add htop
- add btop
- patch neofetch to use shell vars
- Dependencies?
  - some functions declarations , like getMsg(), err(), warn(), and others are repeated in each file
  - we should make a new package that contains those functions, that pkg will be a dependency to other pkgs
  - upon running bpkg install, prompt the user to install the dependencies
  - name this pkg smth like mbshInterface or smth like that -z

### Fix Readability
- bpkg
- curl
- git
- nano
- ncdu

### beanzip
- allow inserting an "extract-to" path as an argument
- add --here flag (shorthand -h)
  - would dump the files in the current dir instead of creating a new one