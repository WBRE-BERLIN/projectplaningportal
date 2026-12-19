<?php

namespace App\Imports;

use RuntimeException;

/** The file is not what the importer reads: broken XML, a document type declaration, another format. */
class InvalidImportFile extends RuntimeException {}
